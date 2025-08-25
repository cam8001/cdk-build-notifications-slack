import { Context } from 'aws-lambda';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { CodePipelineClient, GetPipelineExecutionCommand } from '@aws-sdk/client-codepipeline';
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';

/**
 * AWS CodePipeline Global Notification Handler
 *
 * This Lambda function processes CodePipeline events from EventBridge for ALL pipelines
 * in the account and sends custom threaded notifications to Slack via AWS Chatbot.
 * All notifications for the same pipeline execution are grouped in a single Slack thread.
 */

// Initialize AWS SDK v3 clients
const snsClient = new SNSClient({ region: process.env.AWS_REGION });
const codePipelineClient = new CodePipelineClient({ region: process.env.AWS_REGION });
let dynamoClient: DynamoDBClient | undefined;

// Environment variables
const NOTIFICATION_TOPIC_ARN = process.env.NOTIFICATION_TOPIC_ARN!;
const AWS_REGION = process.env.AWS_REGION!;
const AWS_ACCOUNT_ID = process.env.AWS_ACCOUNT_ID!;
const DEFAULT_SLACK_CHANNEL_ID = process.env.DEFAULT_SLACK_CHANNEL_ID!;
const LOG_LEVEL = process.env.LOG_LEVEL || 'INFO';
const ENABLE_DYNAMODB_CONFIG = process.env.ENABLE_DYNAMODB_CONFIG === 'true';
const CONFIG_TABLE_NAME = process.env.CONFIG_TABLE_NAME || '';

// Initialize DynamoDB client if configuration is enabled
if (ENABLE_DYNAMODB_CONFIG && CONFIG_TABLE_NAME) {
  dynamoClient = new DynamoDBClient({ region: AWS_REGION });
}

interface PipelineConfig {
  slackChannelId?: string;
  enabled: boolean;
  notificationTypes: string[];
}

/**
 * Get pipeline-specific configuration from DynamoDB or use defaults
 */
async function getPipelineConfig(pipelineName: string): Promise<PipelineConfig> {
  if (!dynamoClient || !CONFIG_TABLE_NAME) {
    return {
      slackChannelId: DEFAULT_SLACK_CHANNEL_ID,
      enabled: true,
      notificationTypes: ['all']
    };
  }

  try {
    const result = await dynamoClient.send(new GetItemCommand({
      TableName: CONFIG_TABLE_NAME,
      Key: {
        PK: { S: pipelineName },
        SK: { S: 'config' }
      }
    }));

    if (!result.Item) {
      if (LOG_LEVEL === 'DEBUG') {
        console.log(`No configuration found for pipeline: ${pipelineName}, using defaults`);
      }
      return {
        slackChannelId: DEFAULT_SLACK_CHANNEL_ID,
        enabled: true,
        notificationTypes: ['all']
      };
    }

    return {
      slackChannelId: result.Item.slackChannelId?.S || DEFAULT_SLACK_CHANNEL_ID,
      enabled: result.Item.enabled?.BOOL !== false,
      notificationTypes: result.Item.notificationTypes?.SS || ['all']
    };
  } catch (error) {
    console.error('Failed to get pipeline config:', error);
    return {
      slackChannelId: DEFAULT_SLACK_CHANNEL_ID,
      enabled: true,
      notificationTypes: ['all']
    };
  }
}

/**
 * Get commit information from pipeline execution
 */
async function getCommitInfo(pipelineName: string, executionId: string) {
  try {
    const command = new GetPipelineExecutionCommand({
      pipelineName: pipelineName,
      pipelineExecutionId: executionId
    });

    const response = await codePipelineClient.send(command);
    const pipelineExecution = response.pipelineExecution;

    // Use type assertion to access sourceRevisions property
    if (pipelineExecution && (pipelineExecution as any).sourceRevisions) {
      const sourceRevisions = (pipelineExecution as any).sourceRevisions;
      if (sourceRevisions.length > 0) {
        const revision = sourceRevisions[0];
        return {
          commitId: revision.revisionId,
          commitMessage: revision.revisionSummary,
          commitUrl: revision.revisionUrl
        };
      }
    }
  } catch (error) {
    console.error('Failed to get commit info:', error);
  }

  return null;
}

/**
 * Main Lambda handler function
 * @param event - EventBridge event containing CodePipeline state changes
 * @param context - Lambda execution context
 */
export const handler = async (event: any, context: Context) => {
  console.log("Global pipeline notification handler invoked");
  if (LOG_LEVEL === 'DEBUG') {
    console.log("Event received:", JSON.stringify(event, null, 2));
  }

  // Extract pipeline details from the EventBridge event
  const detail = event.detail;
  const executionId = detail["execution-id"];
  const pipeline = detail.pipeline;
  const state = detail.state;

  console.log(
    `Processing: Pipeline=${pipeline}, ExecutionId=${executionId}, State=${state}`
  );

  // Get pipeline-specific configuration
  const config = await getPipelineConfig(pipeline);
  
  if (!config.enabled) {
    console.log(`Notifications disabled for pipeline: ${pipeline}`);
    return;
  }

  // Generate AWS Console URLs for easy access
  const pipelineUrl = `https://${AWS_REGION}.console.aws.amazon.com/codesuite/codepipeline/pipelines/${pipeline}/view`;
  const executionUrl = `https://${AWS_REGION}.console.aws.amazon.com/codesuite/codepipeline/pipelines/${pipeline}/executions/${executionId}/timeline`;

  let customNotification;

  // Handle Pipeline Execution State Changes (SUCCEEDED, FAILED only - STARTED is ignored)
  if (event["detail-type"] === "CodePipeline Pipeline Execution State Change") {
    if (state === "SUCCEEDED") {
      // Success notification with celebration
      customNotification = {
        version: "1.0",
        source: "custom",
        content: {
          textType: "client-markdown",
          title: "✅ Pipeline Execution Succeeded",
          description:
            `Pipeline \`${pipeline}\` execution \`${executionId}\` completed successfully! 🎉\n\n` +
            `🔗 <${executionUrl}|View Execution Details>\n` +
            `📊 <${pipelineUrl}|View Pipeline>`,
          keywords: ["success", "deployment", "completed"],
        },
        metadata: {
          threadId: `pipeline-${executionId}`,
          summary: "Pipeline succeeded",
        },
      };
    } else if (state === "FAILED") {
      // Failure notification with troubleshooting links
      customNotification = {
        version: "1.0",
        source: "custom",
        content: {
          textType: "client-markdown",
          title: "❌ Pipeline Execution Failed",
          description:
            `Pipeline \`${pipeline}\` execution \`${executionId}\` failed. Please investigate.\n\n` +
            `🔗 <${executionUrl}|View Execution Details>\n` +
            `📊 <${pipelineUrl}|View Pipeline>\n` +
            `📋 <https://${AWS_REGION}.console.aws.amazon.com/cloudwatch/home?region=${AWS_REGION}#logsV2:log-groups|View CloudWatch Logs>`,
          nextSteps: [
            `<${executionUrl}|Check execution timeline>`,
            "Review failed stage logs",
            "Fix issues and retry deployment",
          ],
          keywords: ["failure", "error", "attention-needed"],
        },
        metadata: {
          threadId: `pipeline-${executionId}`,
          summary: "Pipeline failed - action required",
        },
      };
    }
  } else if (
    event["detail-type"] === "CodePipeline Stage Execution State Change"
  ) {
    // Handle individual stage state changes
    const stage = detail.stage;
    const actionExecutionId = detail["action-execution-id"];

    // Create stage-specific URL if action execution ID is available
    const stageUrl = actionExecutionId
      ? `${executionUrl}?selectedStage=${stage}&selectedAction=${actionExecutionId}`
      : executionUrl;

    // Special handling for Source stage STARTED - this becomes the initial thread message
    if (stage === "Source" && state === "STARTED") {
      // Get commit information for the started execution
      const commitInfo = await getCommitInfo(pipeline, executionId);

      let commitSection = "";
      if (commitInfo) {
        const shortCommitId = commitInfo.commitId?.substring(0, 8) || "unknown";
        const commitMessage = commitInfo.commitMessage || "No commit message";
        const commitUrl = commitInfo.commitUrl;

        if (commitUrl) {
          commitSection = `\n\n📝 *Commit:* <${commitUrl}|${shortCommitId}> - ${commitMessage}`;
        } else {
          commitSection = `\n\n📝 *Commit:* ${shortCommitId} - ${commitMessage}`;
        }
      }

      // Create initial thread message when Source stage starts
      customNotification = {
        version: "1.0",
        source: "custom",
        content: {
          textType: "client-markdown",
          title: "🚀 Pipeline Execution Started",
          description:
            `A new build! 😎 Pipeline \`${pipeline}\` execution \`${executionId}\` has started${commitSection}\n\n` +
            `🔗 <${executionUrl}|View Execution>\n` +
            `📊 <${pipelineUrl}|View Pipeline>`,
          nextSteps: [
            "Monitor pipeline progress",
            "Check logs if issues occur",
          ],
        },
        metadata: {
          threadId: `pipeline-${executionId}`, // This groups all messages for this execution
          summary: `Pipeline execution ${executionId}`,
          additionalContext: {
            pipeline: pipeline,
            executionId: executionId,
            startTime: new Date().toISOString(),
            executionUrl: executionUrl,
            pipelineUrl: pipelineUrl,
            commitInfo: commitInfo,
          },
        },
      };
    } else {
      // All other stage events become thread replies
      // Choose appropriate emoji based on stage state
      let stageEmoji = "📝"; // Default
      if (state === "SUCCEEDED") stageEmoji = "✅";
      if (state === "FAILED") stageEmoji = "❌";
      if (state === "STARTED") stageEmoji = "🔄";

      // Create stage update notification (will be a thread reply)
      customNotification = {
        version: "1.0",
        source: "custom",
        content: {
          textType: "client-markdown",
          description:
            `${stageEmoji} Stage \`${stage}\` ${state.toLowerCase()}\n` +
            `🔗 <${stageUrl}|View Stage Details>`,
        },
        metadata: {
          threadId: `pipeline-${executionId}`, // Same threadId groups this with the main message
          summary: `Stage ${stage} ${state.toLowerCase()}`,
        },
      };
    }
  }

  // Send the custom notification to SNS if we created one
  if (customNotification) {
    if (LOG_LEVEL === 'DEBUG') {
      console.log(
        "Sending notification to SNS:",
        JSON.stringify(customNotification, null, 2)
      );
    }

    const command = new PublishCommand({
      TopicArn: NOTIFICATION_TOPIC_ARN,
      Message: JSON.stringify(customNotification),
    });

    try {
      const result = await snsClient.send(command);
      console.log("SNS publish successful:", result.MessageId);
    } catch (error) {
      console.error("SNS publish failed:", error);
      throw error;
    }
  } else {
    console.log("No notification created for this event type/state");
  }

  console.log("Handler completed successfully");
};
