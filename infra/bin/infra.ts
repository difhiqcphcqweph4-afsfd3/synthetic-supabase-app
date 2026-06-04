#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as os from 'os';
import * as path from 'path';
import { LambdaStack } from '../lib/stacks/lambda-stack.js';
import { FrontendStack } from '../lib/stacks/frontend-stack.js';

const app = new cdk.App();

// Resolve environment from CDK context or default to preview-<whoami>
const username = os.userInfo().username;
const environment: string =
  (app.node.tryGetContext('environment') as string | undefined) ?? `preview-${username}`;

// Deploy ID for naming resources
const deploymentId = 'synthetic-supabase-app-1780611001';
const lambdaStackId = `${deploymentId}-lambda-${environment}`;
const frontendStackId = `${deploymentId}-frontend-${environment}`;

// Create Lambda stack first (exposes apiGatewayDomain)
const lambdaStack = new LambdaStack(app, lambdaStackId, {
  environment,
  description: `Lambda + API Gateway stack for ${deploymentId} (${environment})`,
});

// Create Frontend stack — depends on Lambda for apiGatewayDomain
const frontendStack = new FrontendStack(app, frontendStackId, {
  environment,
  buildOutputPath: path.join(__dirname, '..', '..', 'dist'),
  apiGatewayDomain: lambdaStack.apiGatewayDomain,
  description: `Frontend (S3 + CloudFront) stack for ${deploymentId} (${environment})`,
});

// Frontend depends on Lambda stack
frontendStack.addDependency(lambdaStack);

// Apply common tags to all stacks
const tags = {
  Project: deploymentId,
  ManagedBy: 'CDK',
  Environment: environment,
};

for (const [key, value] of Object.entries(tags)) {
  cdk.Tags.of(app).add(key, value);
}
