#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as os from 'os';
import * as path from 'path';
import { LambdaStack } from '../lib/stacks/lambda-stack';
import { FrontendStack } from '../lib/stacks/frontend-stack';

const app = new cdk.App();

// Resolve environment from CDK context, or default to preview-<whoami>
const environment: string =
  app.node.tryGetContext('environment') ?? `preview-${os.userInfo().username}`;

// Project / naming config
const projectName = 'synthetic-supabase-app';
const commonTags: Record<string, string> = {
  Project: projectName,
  ManagedBy: 'CDK',
  Environment: environment,
};

// --- Lambda Stack (API Gateway + Lambda functions) ---
const lambdaStack = new LambdaStack(app, `${projectName}-lambda-${environment}`, {
  environment,
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
});

cdk.Tags.of(lambdaStack).add('Project', commonTags['Project']);
cdk.Tags.of(lambdaStack).add('ManagedBy', commonTags['ManagedBy']);
cdk.Tags.of(lambdaStack).add('Environment', commonTags['Environment']);

// --- Frontend Stack (S3 + CloudFront + /api/* proxy to API Gateway) ---
const frontendStack = new FrontendStack(app, `${projectName}-frontend-${environment}`, {
  environment,
  buildOutputPath: path.join(__dirname, '..', '..', 'dist'),
  apiGatewayDomain: lambdaStack.apiGatewayDomain,
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
});

// Frontend depends on Lambda stack for the API Gateway domain
frontendStack.addDependency(lambdaStack);

cdk.Tags.of(frontendStack).add('Project', commonTags['Project']);
cdk.Tags.of(frontendStack).add('ManagedBy', commonTags['ManagedBy']);
cdk.Tags.of(frontendStack).add('Environment', commonTags['Environment']);
