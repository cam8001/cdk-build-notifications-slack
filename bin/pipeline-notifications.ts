#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { PipelineNotificationStack } from '../lib/pipeline-notification-stack';

const app = new cdk.App();

// Get configuration from context or environment
const slackWorkspaceId = app.node.tryGetContext('slackWorkspaceId') || process.env.SLACK_WORKSPACE_ID;
const defaultSlackChannelId = app.node.tryGetContext('defaultSlackChannelId') || process.env.DEFAULT_SLACK_CHANNEL_ID;
console.log(`Using slackWorkspaceId ${slackWorkspaceId}`);
console.log(`Using defaultSlackChannelId ${defaultSlackChannelId}`);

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
