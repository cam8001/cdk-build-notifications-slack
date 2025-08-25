import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as lambda from 'aws-cdk-lib/aws-lambda-nodejs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as chatbot from 'aws-cdk-lib/aws-chatbot';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as kms from 'aws-cdk-lib/aws-kms';

export interface PipelineNotificationStackProps extends cdk.StackProps {
  slackWorkspaceId: string;
  defaultSlackChannelId: string;
  enableDynamoDbConfig?: boolean;
  logLevel?: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  notificationTopicName?: string;
}

export class PipelineNotificationStack extends cdk.Stack {
  public readonly notificationTopic: sns.Topic;
  public readonly notificationLambda: lambda.NodejsFunction;
  public readonly chatbotConfiguration: chatbot.SlackChannelConfiguration;

  constructor(scope: Construct, id: string, props: PipelineNotificationStackProps) {
    super(scope, id, props);

    // Optional DynamoDB configuration table
    let configTable: dynamodb.Table | undefined;
    if (props.enableDynamoDbConfig) {
      configTable = new dynamodb.Table(this, 'PipelineConfigTable', {
        tableName: `${id}-pipeline-config`,
        partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
        sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
        billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
        encryption: dynamodb.TableEncryption.AWS_MANAGED,
        pointInTimeRecovery: true,
        removalPolicy: cdk.RemovalPolicy.RETAIN
      });
    }

    // SNS Topic for notifications with encryption
    this.notificationTopic = new sns.Topic(this, 'PipelineNotificationTopic', {
      topicName: props.notificationTopicName || `${id}-pipeline-notifications`,
      displayName: 'Global Pipeline Notifications',
      masterKey: kms.Alias.fromAliasName(this, 'SnsKmsKey', 'alias/aws/sns')
    });

    // Lambda function for processing pipeline events
    this.notificationLambda = new lambda.NodejsFunction(this, 'PipelineNotificationLambda', {
      entry: 'src/lambda/pipeline-notifications/index.ts',
      handler: 'handler',
      runtime: cdk.aws_lambda.Runtime.NODEJS_20_X,
      timeout: cdk.Duration.minutes(5),
      memorySize: 256,
      environment: {
        SLACK_WORKSPACE_ID: props.slackWorkspaceId,
        DEFAULT_SLACK_CHANNEL_ID: props.defaultSlackChannelId,
        NOTIFICATION_TOPIC_ARN: this.notificationTopic.topicArn,
        AWS_ACCOUNT_ID: this.account,
        LOG_LEVEL: props.logLevel || 'INFO',
        CONFIG_TABLE_NAME: configTable?.tableName || '',
        ENABLE_DYNAMODB_CONFIG: props.enableDynamoDbConfig ? 'true' : 'false'
      },
      bundling: {
        externalModules: ['@aws-sdk/*']
      },
      logGroup: new logs.LogGroup(this, 'PipelineNotificationLambdaLogGroup', {
        logGroupName: `/aws/lambda/${id}-pipeline-notifications`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY
      })
    });

    // Grant permissions
    this.notificationTopic.grantPublish(this.notificationLambda);
    
    if (configTable) {
      configTable.grantReadData(this.notificationLambda);
    }

    // Grant CodePipeline read permissions (account-wide)
    this.notificationLambda.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'codepipeline:GetPipelineExecution',
          'codepipeline:GetPipeline',
          'codepipeline:ListPipelineExecutions'
        ],
        resources: [`arn:aws:codepipeline:${this.region}:${this.account}:*`]
      })
    );

    // EventBridge rule for ALL CodePipeline events
    const pipelineEventsRule = new events.Rule(this, 'GlobalPipelineEventsRule', {
      eventPattern: {
        source: ['aws.codepipeline'],
        detailType: [
          'CodePipeline Pipeline Execution State Change',
          'CodePipeline Stage Execution State Change'
        ]
        // No pipeline filter - monitor ALL pipelines
      },
      targets: [new targets.LambdaFunction(this.notificationLambda)]
    });

    // Explicitly grant EventBridge permission to invoke Lambda (CDK usually handles this, but being explicit)
    this.notificationLambda.addPermission('AllowEventBridgeInvocation', {
      principal: new iam.ServicePrincipal('events.amazonaws.com'),
      sourceArn: pipelineEventsRule.ruleArn,
      action: 'lambda:InvokeFunction'
    });

    // AWS Chatbot configuration with enhanced IAM role
    const chatbotRole = new iam.Role(this, 'ChatbotRole', {
      roleName: `${id}-chatbot-role`,
      assumedBy: new iam.ServicePrincipal('chatbot.amazonaws.com'),
      inlinePolicies: {
        ChatbotPolicy: new iam.PolicyDocument({
          statements: [
            // CloudWatch permissions for metrics and monitoring
            new iam.PolicyStatement({
              sid: 'CloudWatchAccess',
              effect: iam.Effect.ALLOW,
              actions: [
                'cloudwatch:GetMetricStatistics',
                'cloudwatch:ListMetrics',
                'cloudwatch:GetMetricData'
              ],
              resources: ['*'],
              conditions: {
                StringEquals: {
                  'cloudwatch:namespace': ['AWS/CodePipeline', 'AWS/CodeBuild', 'AWS/Lambda']
                }
              }
            }),
            // CodePipeline permissions for pipeline information
            new iam.PolicyStatement({
              sid: 'CodePipelineAccess',
              effect: iam.Effect.ALLOW,
              actions: [
                'codepipeline:GetPipeline',
                'codepipeline:GetPipelineExecution',
                'codepipeline:GetPipelineState',
                'codepipeline:ListPipelineExecutions',
                'codepipeline:ListPipelines'
              ],
              resources: [`arn:aws:codepipeline:${this.region}:${this.account}:*`]
            }),
            // Logs permissions for troubleshooting
            new iam.PolicyStatement({
              sid: 'LogsAccess',
              effect: iam.Effect.ALLOW,
              actions: [
                'logs:DescribeLogGroups',
                'logs:DescribeLogStreams',
                'logs:GetLogEvents'
              ],
              resources: [
                `arn:aws:logs:${this.region}:${this.account}:log-group:/aws/codepipeline/*`,
                `arn:aws:logs:${this.region}:${this.account}:log-group:/aws/codebuild/*`,
                `arn:aws:logs:${this.region}:${this.account}:log-group:/aws/lambda/*`
              ]
            })
          ]
        })
      }
    });

    this.chatbotConfiguration = new chatbot.SlackChannelConfiguration(this, 'SlackChannelConfiguration', {
      slackChannelConfigurationName: `${id}-notifications`,
      slackWorkspaceId: props.slackWorkspaceId,
      slackChannelId: props.defaultSlackChannelId,
      role: chatbotRole,
      loggingLevel: chatbot.LoggingLevel.ERROR,
      logRetention: logs.RetentionDays.ONE_WEEK,
      // Use custom managed policies instead of AWS managed policies for better security
      guardrailPolicies: [
        // Create a custom read-only policy instead of using AWS managed ReadOnlyAccess
        new iam.ManagedPolicy(this, 'ChatbotGuardrailPolicy', {
          managedPolicyName: `${id}-chatbot-guardrail-policy`,
          statements: [
            new iam.PolicyStatement({
              sid: 'ReadOnlyAccess',
              effect: iam.Effect.ALLOW,
              actions: [
                'codepipeline:Get*',
                'codepipeline:List*',
                'codebuild:BatchGet*',
                'codebuild:List*',
                'cloudwatch:Get*',
                'cloudwatch:List*',
                'cloudwatch:Describe*',
                'logs:Describe*',
                'logs:Get*'
              ],
              resources: ['*']
            })
          ]
        })
      ]
    });

    // Outputs
    new cdk.CfnOutput(this, 'NotificationTopicArn', {
      value: this.notificationTopic.topicArn,
      description: 'SNS Topic ARN for pipeline notifications'
    });

    new cdk.CfnOutput(this, 'NotificationLambdaArn', {
      value: this.notificationLambda.functionArn,
      description: 'Lambda function ARN for processing pipeline events'
    });

    new cdk.CfnOutput(this, 'ChatbotConfigurationArn', {
      value: this.chatbotConfiguration.slackChannelConfigurationArn,
      description: 'AWS Chatbot configuration ARN'
    });

    if (configTable) {
      new cdk.CfnOutput(this, 'ConfigTableName', {
        value: configTable.tableName,
        description: 'DynamoDB table for pipeline configuration'
      });
    }
  }
}
