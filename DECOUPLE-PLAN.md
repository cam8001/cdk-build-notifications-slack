# Standalone Pipeline Notification System - Decoupling Plan

## Executive Summary

This plan outlines the creation of a standalone, reusable AWS CodePipeline notification system that can monitor ALL pipelines in an AWS account and send rich, threaded notifications to Slack. The system will be decoupled from the existing Hono project and designed as a general-purpose solution.

## High-Level Goals

1. **Universal Pipeline Monitoring**: Monitor all CodePipeline executions across an entire AWS account
2. **Rich Slack Notifications**: Send detailed, threaded notifications with commit information, execution links, and status updates
3. **Reusable Architecture**: Create a standalone CDK stack that can be deployed in any AWS account
4. **Security Best Practices**: Implement least-privilege IAM policies and secure configuration management
5. **Scalable Design**: Handle multiple concurrent pipeline executions efficiently
6. **Easy Configuration**: Simple deployment with minimal configuration requirements

## Current System Analysis

### Existing Hono Implementation
- **Scope**: Single pipeline monitoring (HonoPipelineStack only)
- **Components**: SNS Topic, Lambda Function, AWS Chatbot, EventBridge Rule
- **Lambda Runtime**: Node.js 22.x
- **Notification Features**: Threaded messages, commit info, execution links, emoji status indicators
- **Configuration**: Hardcoded/context-based Slack workspace and channel IDs

### Key Strengths to Preserve
- Excellent Lambda function logic for message formatting
- Threaded conversation approach for pipeline executions
- Rich commit information integration
- Clean separation between pipeline events and stage events
- Comprehensive error handling and logging

## Proposed Architecture

### 1. Core Components

#### A. EventBridge Rule (Account-Wide)
```typescript
// Monitor ALL CodePipeline events across the account
eventPattern: {
  source: ['aws.codepipeline'],
  detailType: [
    'CodePipeline Pipeline Execution State Change',
    'CodePipeline Stage Execution State Change'
  ]
  // NO pipeline name filter - catch all pipelines
}
```

#### B. Lambda Function (Enhanced)
- **Runtime**: Node.js 22.x (maintain compatibility)
- **Source**: Enhanced version of existing pipeline-notifications Lambda
- **Enhancements**:
  - Pipeline name filtering/routing logic
  - Configuration-driven Slack channel mapping
  - Enhanced error handling for unknown pipelines
  - Metrics and observability improvements

#### C. SNS Topic
- **Purpose**: Decouple Lambda from AWS Chatbot
- **Naming**: `pipeline-notifications-global`
- **Configuration**: Standard topic with DLQ for failed deliveries

#### D. AWS Chatbot Configuration
- **Scope**: Account-wide Slack integration
- **Channels**: Configurable via parameters
- **Permissions**: Read-only access to CodePipeline and CloudWatch

#### E. DynamoDB Table (Optional Enhancement)
- **Purpose**: Store pipeline-to-channel mappings and notification preferences
- **Schema**: 
  ```
  PK: pipeline-name
  SK: config
  slackChannelId: string
  enabled: boolean
  notificationTypes: string[]
  ```

### 2. Security Architecture

#### IAM Roles and Policies
```typescript
// Lambda Execution Role
const lambdaRole = new iam.Role(this, 'PipelineNotificationLambdaRole', {
  assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
  managedPolicies: [
    iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')
  ],
  inlinePolicies: {
    PipelineNotificationPolicy: new iam.PolicyDocument({
      statements: [
        // SNS publish permissions
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: ['sns:Publish'],
          resources: [notificationTopic.topicArn]
        }),
        // CodePipeline read permissions (account-wide)
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: [
            'codepipeline:GetPipelineExecution',
            'codepipeline:GetPipeline',
            'codepipeline:ListPipelineExecutions'
          ],
          resources: [`arn:aws:codepipeline:${this.region}:${this.account}:*`]
        }),
        // Optional: DynamoDB permissions for configuration
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: [
            'dynamodb:GetItem',
            'dynamodb:Query'
          ],
          resources: [configTable.tableArn]
        })
      ]
    })
  }
});

// Chatbot Role (minimal permissions)
const chatbotRole = new iam.Role(this, 'ChatbotRole', {
  assumedBy: new iam.ServicePrincipal('chatbot.amazonaws.com'),
  inlinePolicies: {
    ChatbotPolicy: new iam.PolicyDocument({
      statements: [
        // CloudWatch metrics (read-only)
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: [
            'cloudwatch:GetMetricStatistics',
            'cloudwatch:ListMetrics'
          ],
          resources: ['*'],
          conditions: {
            StringEquals: {
              'cloudwatch:namespace': ['AWS/CodePipeline', 'AWS/CodeBuild']
            }
          }
        }),
        // CodePipeline read-only (account-wide)
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: [
            'codepipeline:GetPipeline',
            'codepipeline:GetPipelineExecution',
            'codepipeline:GetPipelineState',
            'codepipeline:ListPipelineExecutions'
          ],
          resources: [`arn:aws:codepipeline:${this.region}:${this.account}:pipeline/*`]
        })
      ]
    })
  }
});
```

### 3. Configuration Management

#### CDK Parameters
```typescript
interface PipelineNotificationStackProps extends StackProps {
  slackWorkspaceId: string;
  defaultSlackChannelId: string;
  enableDynamoDbConfig?: boolean;
  logLevel?: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
}
```

#### Environment Variables
```typescript
environment: {
  SLACK_WORKSPACE_ID: props.slackWorkspaceId,
  DEFAULT_SLACK_CHANNEL_ID: props.defaultSlackChannelId,
  NOTIFICATION_TOPIC_ARN: notificationTopic.topicArn,
  AWS_ACCOUNT_ID: this.account,
  LOG_LEVEL: props.logLevel || 'INFO',
  CONFIG_TABLE_NAME: configTable?.tableName || '',
  ENABLE_DYNAMODB_CONFIG: props.enableDynamoDbConfig ? 'true' : 'false'
}
```

## Implementation Plan

### Phase 1: Core Infrastructure (Week 1)
1. **Create new CDK stack**: `PipelineNotificationStack`
2. **Implement EventBridge rule**: Account-wide CodePipeline monitoring
3. **Create SNS topic**: With DLQ and encryption
4. **Set up Lambda function**: Enhanced version of existing code
5. **Configure AWS Chatbot**: Account-wide Slack integration
6. **Basic IAM policies**: Least-privilege access

### Phase 2: Enhanced Lambda Logic (Week 1-2)
1. **Port existing Lambda code**: From Hono project
2. **Add pipeline filtering**: Logic to handle multiple pipelines
3. **Implement configuration**: Support for multiple Slack channels
4. **Enhanced error handling**: Graceful failure for unknown pipelines
5. **Add logging and metrics**: CloudWatch integration
6. **Testing**: Unit tests and integration tests

### Phase 3: Configuration Management (Week 2)
1. **DynamoDB table**: Optional pipeline configuration storage
2. **Configuration API**: Lambda functions for managing pipeline settings
3. **Default routing**: Fallback to default channel for unconfigured pipelines
4. **Validation**: Input validation and error handling

### Phase 4: Security Hardening (Week 2-3)
1. **CDK Nag compliance**: Security rule validation
2. **Encryption**: SNS topic and DynamoDB encryption at rest
3. **VPC considerations**: Optional VPC deployment
4. **Secrets management**: Secure handling of Slack credentials
5. **Monitoring**: CloudWatch alarms and dashboards

### Phase 5: Documentation and Deployment (Week 3)
1. **README documentation**: Deployment and configuration guide
2. **CDK deployment scripts**: Automated deployment
3. **Testing in staging**: Full end-to-end testing
4. **Production deployment**: Rollout strategy

## Technical Implementation Details

### 1. Enhanced Lambda Function Structure

```typescript
// src/lambda/pipeline-notifications/index.ts
import { Context } from 'aws-lambda';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { CodePipelineClient, GetPipelineExecutionCommand } from '@aws-sdk/client-codepipeline';
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';

interface PipelineConfig {
  slackChannelId?: string;
  enabled: boolean;
  notificationTypes: string[];
}

class PipelineNotificationHandler {
  private snsClient: SNSClient;
  private codePipelineClient: CodePipelineClient;
  private dynamoClient?: DynamoDBClient;
  
  constructor() {
    this.snsClient = new SNSClient({ region: process.env.AWS_REGION });
    this.codePipelineClient = new CodePipelineClient({ region: process.env.AWS_REGION });
    
    if (process.env.ENABLE_DYNAMODB_CONFIG === 'true') {
      this.dynamoClient = new DynamoDBClient({ region: process.env.AWS_REGION });
    }
  }

  async getPipelineConfig(pipelineName: string): Promise<PipelineConfig> {
    if (!this.dynamoClient) {
      return {
        slackChannelId: process.env.DEFAULT_SLACK_CHANNEL_ID,
        enabled: true,
        notificationTypes: ['all']
      };
    }

    try {
      const result = await this.dynamoClient.send(new GetItemCommand({
        TableName: process.env.CONFIG_TABLE_NAME,
        Key: {
          PK: { S: pipelineName },
          SK: { S: 'config' }
        }
      }));

      if (!result.Item) {
        return {
          slackChannelId: process.env.DEFAULT_SLACK_CHANNEL_ID,
          enabled: true,
          notificationTypes: ['all']
        };
      }

      return {
        slackChannelId: result.Item.slackChannelId?.S || process.env.DEFAULT_SLACK_CHANNEL_ID,
        enabled: result.Item.enabled?.BOOL !== false,
        notificationTypes: result.Item.notificationTypes?.SS || ['all']
      };
    } catch (error) {
      console.error('Failed to get pipeline config:', error);
      return {
        slackChannelId: process.env.DEFAULT_SLACK_CHANNEL_ID,
        enabled: true,
        notificationTypes: ['all']
      };
    }
  }

  async handleEvent(event: any): Promise<void> {
    const detail = event.detail;
    const pipelineName = detail.pipeline;
    
    // Get pipeline-specific configuration
    const config = await this.getPipelineConfig(pipelineName);
    
    if (!config.enabled) {
      console.log(`Notifications disabled for pipeline: ${pipelineName}`);
      return;
    }

    // Rest of the existing logic with enhancements...
    // [Include the existing message formatting logic from Hono]
  }
}

export const handler = async (event: any, context: Context) => {
  const notificationHandler = new PipelineNotificationHandler();
  await notificationHandler.handleEvent(event);
};
```

### 2. CDK Stack Implementation

```typescript
// lib/pipeline-notification-stack.ts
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

    // SNS Topic for notifications
    this.notificationTopic = new sns.Topic(this, 'PipelineNotificationTopic', {
      topicName: props.notificationTopicName || `${id}-pipeline-notifications`,
      displayName: 'Global Pipeline Notifications',
      enforceSSL: true
    });

    // Lambda function for processing pipeline events
    this.notificationLambda = new lambda.NodejsFunction(this, 'PipelineNotificationLambda', {
      entry: 'src/lambda/pipeline-notifications/index.ts',
      handler: 'handler',
      runtime: cdk.aws_lambda.Runtime.NODEJS_22_X,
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
      logRetention: logs.RetentionDays.ONE_MONTH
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

    // AWS Chatbot configuration
    const chatbotRole = new iam.Role(this, 'ChatbotRole', {
      roleName: `${id}-chatbot-role`,
      assumedBy: new iam.ServicePrincipal('chatbot.amazonaws.com'),
      inlinePolicies: {
        ChatbotPolicy: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              effect: iam.Effect.ALLOW,
              actions: [
                'cloudwatch:GetMetricStatistics',
                'cloudwatch:ListMetrics'
              ],
              resources: ['*'],
              conditions: {
                StringEquals: {
                  'cloudwatch:namespace': ['AWS/CodePipeline', 'AWS/CodeBuild']
                }
              }
            }),
            new iam.PolicyStatement({
              effect: iam.Effect.ALLOW,
              actions: [
                'codepipeline:GetPipeline',
                'codepipeline:GetPipelineExecution',
                'codepipeline:GetPipelineState',
                'codepipeline:ListPipelineExecutions'
              ],
              resources: [`arn:aws:codepipeline:${this.region}:${this.account}:*`]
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
      guardrailPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('ReadOnlyAccess')
      ],
      userRoleRequired: false
    });

    // Subscribe Chatbot to SNS topic
    this.notificationTopic.addSubscription(
      new subscriptions.UrlSubscription(
        `https://global.sns-api.chatbot.amazonaws.com/v1/webhooks/sns/${this.chatbotConfiguration.slackChannelConfigurationArn.split('/').pop()}`,
        {
          protocol: sns.SubscriptionProtocol.HTTPS
        }
      )
    );

    // CloudWatch Dashboard (optional)
    // [Implementation for monitoring dashboard]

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
```

### 3. Deployment Configuration

```typescript
// bin/pipeline-notifications.ts
#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { PipelineNotificationStack } from '../lib/pipeline-notification-stack';

const app = new cdk.App();

// Get configuration from context or environment
const slackWorkspaceId = app.node.tryGetContext('slackWorkspaceId') || process.env.SLACK_WORKSPACE_ID;
const defaultSlackChannelId = app.node.tryGetContext('defaultSlackChannelId') || process.env.DEFAULT_SLACK_CHANNEL_ID;

if (!slackWorkspaceId || !defaultSlackChannelId) {
  throw new Error('slackWorkspaceId and defaultSlackChannelId must be provided via context or environment variables');
}

new PipelineNotificationStack(app, 'PipelineNotificationStack', {
  slackWorkspaceId,
  defaultSlackChannelId,
  enableDynamoDbConfig: app.node.tryGetContext('enableDynamoDbConfig') === 'true',
  logLevel: app.node.tryGetContext('logLevel') || 'INFO',
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
```

## Security Considerations

### 1. IAM Permissions
- **Principle of Least Privilege**: Lambda only has permissions to read CodePipeline data and publish to SNS
- **Resource-Specific Permissions**: Where possible, limit permissions to specific resources
- **No Admin Permissions**: Chatbot role has read-only access with guardrail policies

### 2. Data Encryption
- **SNS Topic**: Encryption in transit and at rest
- **DynamoDB**: AWS managed encryption
- **Lambda Environment Variables**: Encrypted at rest

### 3. Network Security
- **VPC Deployment**: Optional VPC deployment for enhanced network isolation
- **Security Groups**: Restrictive security groups if VPC deployed
- **NAT Gateway**: For Lambda internet access if in private subnet

### 4. Monitoring and Alerting
- **CloudWatch Alarms**: Monitor Lambda errors, SNS delivery failures
- **AWS Config**: Monitor configuration compliance
- **CloudTrail**: Audit API calls

## Testing Strategy

### 1. Unit Tests
- Lambda function logic
- Message formatting
- Configuration handling
- Error scenarios

### 2. Integration Tests
- End-to-end pipeline event processing
- SNS message delivery
- Slack notification delivery
- DynamoDB configuration retrieval

### 3. Load Testing
- Multiple concurrent pipeline executions
- High-frequency event processing
- SNS throughput limits

## Monitoring and Observability

### 1. CloudWatch Metrics
- Lambda invocations, errors, duration
- SNS message delivery success/failure
- DynamoDB read/write metrics

### 2. CloudWatch Logs
- Structured logging with correlation IDs
- Pipeline execution tracking
- Error logging and debugging

### 3. CloudWatch Dashboard
- Real-time monitoring of notification system health
- Pipeline execution trends
- Error rate monitoring

## Migration Strategy

### 1. Parallel Deployment
- Deploy standalone system alongside existing Hono notifications
- Test with subset of pipelines initially
- Gradual migration of pipeline monitoring

### 2. Configuration Migration
- Export existing Slack configuration from Hono
- Import into new DynamoDB configuration table
- Validate notification delivery

### 3. Rollback Plan
- Keep existing Hono notifications active during migration
- Quick rollback capability if issues arise
- Monitoring to ensure no notification gaps

## Cost Considerations

### 1. AWS Services Costs
- **Lambda**: Pay per invocation (~$0.20 per 1M requests)
- **SNS**: Pay per message (~$0.50 per 1M messages)
- **DynamoDB**: Pay per request (~$0.25 per 1M read requests)
- **EventBridge**: Pay per event (~$1.00 per 1M events)
- **AWS Chatbot**: No additional charges

### 2. Estimated Monthly Costs
- **Small Account** (10 pipelines, 100 executions/month): ~$5-10
- **Medium Account** (50 pipelines, 500 executions/month): ~$15-25
- **Large Account** (200 pipelines, 2000 executions/month): ~$50-75

## Success Criteria

### 1. Functional Requirements
- ✅ Monitor all CodePipeline executions in account
- ✅ Send rich, threaded Slack notifications
- ✅ Include commit information and execution links
- ✅ Support multiple Slack channels
- ✅ Handle pipeline execution and stage events

### 2. Non-Functional Requirements
- ✅ 99.9% notification delivery success rate
- ✅ <30 second notification latency
- ✅ Support for 1000+ pipeline executions per day
- ✅ Zero maintenance overhead
- ✅ Cost under $100/month for large accounts

### 3. Security Requirements
- ✅ Least-privilege IAM policies
- ✅ Encryption at rest and in transit
- ✅ No hardcoded secrets
- ✅ CDK Nag compliance
- ✅ Audit logging enabled

## Future Enhancements

### 1. Advanced Features
- **Custom Message Templates**: Configurable notification formats
- **Notification Filtering**: Advanced filtering based on pipeline attributes
- **Multiple Slack Workspaces**: Support for multiple Slack integrations
- **Microsoft Teams Support**: Additional notification channels

### 2. Operational Improvements
- **Configuration UI**: Web interface for managing pipeline settings
- **Notification Analytics**: Metrics on notification effectiveness
- **Auto-Discovery**: Automatic detection of new pipelines
- **Notification Scheduling**: Quiet hours and notification batching

### 3. Integration Enhancements
- **JIRA Integration**: Link pipeline failures to JIRA tickets
- **PagerDuty Integration**: Critical failure alerting
- **Email Notifications**: Fallback notification method
- **Webhook Support**: Generic webhook notifications

## Conclusion

This plan provides a comprehensive approach to creating a standalone, scalable, and secure pipeline notification system. The design leverages the proven architecture from the Hono project while extending it to support account-wide monitoring with enhanced configuration management and security features.

The phased implementation approach ensures a smooth transition with minimal risk, while the extensive testing and monitoring strategy ensures reliability and maintainability. The system is designed to be cost-effective and requires minimal operational overhead once deployed.

The architecture follows AWS best practices for security, scalability, and observability, making it suitable for production deployment in enterprise environments.
