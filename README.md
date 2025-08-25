# AWS CodePipeline Slack Notification System

A standalone, account-wide AWS CodePipeline notification system that sends rich, threaded Slack notifications for all pipeline executions in your AWS account.

## 🚀 Features

- **Account-Wide Monitoring**: Automatically monitors ALL CodePipeline executions across your AWS account
- **Rich Slack Notifications**: Detailed notifications with commit information, execution links, and status updates
- **Threaded Conversations**: All notifications for a single pipeline execution are grouped in Slack threads
- **Real-Time Updates**: Immediate notifications for pipeline starts, stage changes, and completions
- **Security Best Practices**: Least-privilege IAM policies and encrypted SNS topics
- **Easy Deployment**: Single CDK stack deployment with minimal configuration

## 📋 Prerequisites

- AWS CLI configured with appropriate permissions
- Node.js 18+ and npm
- AWS CDK CLI installed (`npm install -g aws-cdk`)
- Slack workspace with admin permissions to configure AWS Chatbot
  - You will also need to get your unique workspace and channel IDs from Slack, so the notifications have a target.

## 🏗️ Architecture

```
CodePipeline Events → EventBridge → Lambda → SNS → AWS Chatbot → Slack
```

### Components

- **EventBridge Rule**: Captures all CodePipeline state changes
- **Lambda Function**: Processes events and formats rich notifications
- **SNS Topic**: Decouples Lambda from Chatbot (encrypted with KMS)
- **AWS Chatbot**: Delivers formatted messages to Slack channels
- **IAM Roles**: Least-privilege security with custom managed policies

## 🛠️ Installation

### 1. Clone and Setup

```bash
git clone <repository-url>
cd slack-build-notifications
npm install
```

### 2. Configure Environment

Set your Slack workspace and channel IDs:

```bash
export SLACK_WORKSPACE_ID="MYWORKSPACE"
export DEFAULT_SLACK_CHANNEL_ID="MYCHANNEL"
```

Or use CDK context:

```bash
cdk deploy -c slackWorkspaceId=MYWORKSPACE -c defaultSlackChannelId=MYCHANNEL
```

### 3. Deploy the Stack

```bash
# Synthesize to check for errors
cdk synth

# Deploy to your AWS account
cdk deploy
```

### 4. Complete Manual Configuration

After deployment, you must manually configure the SNS topic in AWS Chatbot:

1. Go to [AWS Chatbot Console](https://console.aws.amazon.com/chatbot/)
2. Find your configuration: `PipelineNotificationStack-notifications`
3. Edit the configuration
4. Add the SNS Topic ARN (from CDK outputs)
5. Save the configuration

This step is required due to CDK version limitations and ensures the SNS → Chatbot integration works properly.

## 📊 Outputs

After deployment, the stack provides these outputs:

- **NotificationTopicArn**: SNS topic ARN for pipeline notifications
- **NotificationLambdaArn**: Lambda function ARN for monitoring
- **ChatbotConfigurationArn**: AWS Chatbot configuration ARN

## 🔧 Configuration Options

### Environment Variables

The Lambda function supports these environment variables:

- `SLACK_WORKSPACE_ID`: Your Slack workspace ID (required)
- `DEFAULT_SLACK_CHANNEL_ID`: Default Slack channel for notifications (required)
- `LOG_LEVEL`: Logging level (DEBUG, INFO, WARN, ERROR) - default: INFO
- `ENABLE_DYNAMODB_CONFIG`: Enable DynamoDB configuration table - default: false

### CDK Context Parameters

```bash
cdk deploy \
  -c slackWorkspaceId=YOURWORKSPACE \
  -c defaultSlackChannelId=YOURCHANNEL \
  -c enableDynamoDbConfig=true \
  -c logLevel=DEBUG
```

### Optional DynamoDB Configuration

Optionally, you can store multiple configurations (for multiple pipelines) in Dynamo. There is no UI for this,
but the notifications lambda will read values from Dynamo if they exist. Configurations in Dynamo are keyed to pipeline name.

To enable:

```bash
cdk deploy -c enableDynamoDbConfig=true
```

This creates a DynamoDB table for pipeline-specific configuration:

```json
{
  "PK": "pipeline-name",
  "SK": "config",
  "slackChannelId": "YOURCHANNEL",
  "enabled": true,
  "notificationTypes": ["all"]
}
```

## 📱 Notification Types

The system sends different types of notifications:

### Pipeline Execution Events
- **🚀 Pipeline Started**: When a pipeline execution begins (with commit info)
- **✅ Pipeline Succeeded**: When a pipeline execution completes successfully
- **❌ Pipeline Failed**: When a pipeline execution fails (with troubleshooting links)

### Stage Execution Events
- **🔄 Stage Started**: When individual stages begin
- **✅ Stage Succeeded**: When individual stages complete
- **❌ Stage Failed**: When individual stages fail

All stage events are threaded under the main pipeline execution message.

## 🔍 Troubleshooting

### Check Lambda Logs

```bash
aws logs describe-log-streams \
  --log-group-name "/aws/lambda/PipelineNotificationStack-pipeline-notifications" \
  --order-by LastEventTime --descending --max-items 5

aws logs get-log-events \
  --log-group-name "/aws/lambda/PipelineNotificationStack-pipeline-notifications" \
  --log-stream-name "<LATEST_STREAM_NAME>"
```

### Verify SNS Subscription

```bash
aws sns list-subscriptions-by-topic \
  --topic-arn "arn:aws:sns:REGION:ACCOUNT:PipelineNotificationStack-pipeline-notifications"
```

The subscription should show `"SubscriptionArn": "arn:aws:sns:..."` (not "PendingConfirmation").

### Common Issues

1. **No notifications in Slack**: 
   - Verify manual SNS topic configuration in AWS Chatbot
   - Check Lambda logs for errors
   - Ensure pipeline executions are actually running

2. **Lambda function errors**:
   - Check IAM permissions
   - Verify environment variables are set correctly
   - Review CloudWatch logs for specific error messages

3. **SNS subscription pending**:
   - Complete the manual AWS Chatbot configuration step
   - The subscription will remain pending until Chatbot is properly configured

## 🔒 Security

### IAM Permissions

The system follows least-privilege principles:

- **Lambda Role**: Only SNS publish and CodePipeline read permissions
- **Chatbot Role**: Read-only access to CloudWatch and CodePipeline
- **Custom Managed Policies**: Avoids overly broad AWS managed policies

### Encryption

- **SNS Topic**: Encrypted using AWS managed KMS key (`alias/aws/sns`)
- **CloudWatch Logs**: Encrypted with default CloudWatch encryption
- **DynamoDB**: AWS managed encryption (when enabled)

## 🚀 Advanced Usage

### Custom Notification Logic

Modify `src/lambda/pipeline-notifications/index.ts` to customize:

- Message formatting
- Filtering logic
- Additional AWS service integrations
- Custom emoji and styling

### Multi-Channel Support

With DynamoDB configuration enabled, you can route different pipelines to different Slack channels by updating the configuration table.

### Monitoring and Alerting

The system includes CloudWatch metrics for:
- Lambda invocations and errors
- SNS message publishing
- Pipeline execution tracking

## 📝 Development

### Project Structure

```
├── bin/                          # CDK app entry point
├── lib/                          # CDK stack definitions
├── src/lambda/                   # Lambda function source
├── test/                         # Unit tests
├── cdk.json                      # CDK configuration
├── package.json                  # Dependencies
└── README.md                     # This file
```

### Local Development

```bash
# Install dependencies
npm install

# Run tests
npm test

# Build TypeScript
npm run build

# Watch for changes
npm run watch
```

### CDK Commands

```bash
# Synthesize CloudFormation template
cdk synth

# Deploy stack
cdk deploy

# Compare deployed stack with current state
cdk diff

# Destroy stack
cdk destroy
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new functionality
5. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details.

## 🆘 Support

For issues and questions:

1. Check the troubleshooting section above
2. Review CloudWatch logs for specific errors
3. Verify AWS Chatbot configuration is complete
4. Open an issue with detailed error information

---

**Note**: This system was designed to be a standalone, reusable solution for AWS CodePipeline notifications. It evolved from a single-pipeline notification system into a comprehensive, account-wide monitoring solution.
