#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as os from 'os';
import * as path from 'path';
import { LambdaStack } from '../lib/stacks/lambda-stack.js';
import { FrontendStack } from '../lib/stacks/frontend-stack.js';

const app = new cdk.App();

// Resolve environment from CDK context, or fall back to "preview-<whoami>"
const environment: string =
  (app.node.tryGetContext('environment') as string | undefined) ??
  `preview-${os.userInfo().username}`;

const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};

// -------------------------------------------------------------------------
// 1. Lambda + API Gateway stack
// -------------------------------------------------------------------------
const lambdaStack = new LambdaStack(app, `LambdaStack-${environment}`, {
  environment,
  env,
});

// -------------------------------------------------------------------------
// 2. Frontend stack (S3 + CloudFront + /api/* proxy to API Gateway)
//    Depends on LambdaStack for the API Gateway domain
// -------------------------------------------------------------------------
const buildOutputPath = path.resolve(__dirname, '..', '..', 'dist');

const frontendStack = new FrontendStack(app, `FrontendStack-${environment}`, {
  environment,
  buildOutputPath,
  apiGatewayDomain: lambdaStack.apiGatewayDomain,
  env,
});

// FrontendStack must be deployed after LambdaStack
frontendStack.addDependency(lambdaStack);

// -------------------------------------------------------------------------
// 3. Shared tags for all stacks
// -------------------------------------------------------------------------
const tags: Record<string, string> = {
  Project: 'synthetic-supabase-app',
  ManagedBy: 'CDK',
  Environment: environment,
};

for (const [key, value] of Object.entries(tags)) {
  cdk.Tags.of(app).add(key, value);
}
