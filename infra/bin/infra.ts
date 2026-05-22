#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as os from 'os';
import * as path from 'path';
import { LambdaStack } from '../lib/stacks/lambda-stack';
import { FrontendStack } from '../lib/stacks/frontend-stack';

const app = new cdk.App();

// Resolve environment: CDK context > default to preview-<username>
const environment: string =
  (app.node.tryGetContext('environment') as string | undefined) ??
  `preview-${os.userInfo().username}`;

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};

// ---------------------------------------------------------------
// 1. Lambda Stack (API Gateway + Lambda functions)
// ---------------------------------------------------------------
const lambdaStack = new LambdaStack(app, 'LambdaStack', {
  environment,
  env,
  tags: {
    Project: 'SyntheticSupabaseApp',
    ManagedBy: 'CDK',
    Environment: environment,
  },
});

// ---------------------------------------------------------------
// 2. Frontend Stack (S3 + CloudFront + /api/* proxy)
//    Depends on LambdaStack for the API Gateway domain.
//    buildOutputPath is relative to infra/bin/ → ../dist resolves
//    to the repo-root dist/ folder.
// ---------------------------------------------------------------
const frontendStack = new FrontendStack(app, 'FrontendStack', {
  environment,
  buildOutputPath: path.join(__dirname, '..', '..', 'dist'),
  apiGatewayDomain: lambdaStack.apiGatewayDomain,
  env,
  tags: {
    Project: 'SyntheticSupabaseApp',
    ManagedBy: 'CDK',
    Environment: environment,
  },
});

// Explicit dependency: FrontendStack must be deployed after LambdaStack
frontendStack.addDependency(lambdaStack);
