#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as os from 'os';
import * as path from 'path';
import { LambdaStack } from '../lib/stacks/lambda-stack';
import { FrontendStack } from '../lib/stacks/frontend-stack';

const app = new cdk.App();

// Resolve environment: CDK context "environment" or default to "preview-<whoami>"
const environment: string =
  app.node.tryGetContext('environment') ?? `preview-${os.userInfo().username}`;

// ---------------------------------------------------------------------------
// Stacks
// ---------------------------------------------------------------------------

const lambdaStack = new LambdaStack(app, `LambdaStack-${environment}`, {
  environment,
  description: `Lambda + API Gateway stack for synthetic-supabase-app (${environment})`,
});

const frontendStack = new FrontendStack(app, `FrontendStack-${environment}`, {
  environment,
  buildOutputPath: path.join(__dirname, '..', '..', 'dist'),
  apiGatewayDomain: lambdaStack.apiGatewayDomain,
  description: `S3 + CloudFront frontend stack for synthetic-supabase-app (${environment})`,
});

// FrontendStack depends on LambdaStack being synthesised first
frontendStack.addDependency(lambdaStack);

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------
cdk.Tags.of(app).add('Project', 'synthetic-supabase-app');
cdk.Tags.of(app).add('ManagedBy', 'CDK');
cdk.Tags.of(app).add('Environment', environment);
