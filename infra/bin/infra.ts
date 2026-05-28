#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as os from 'os';
import * as path from 'path';
import { LambdaStack } from '../lib/stacks/lambda-stack.js';
import { FrontendStack } from '../lib/stacks/frontend-stack.js';

const app = new cdk.App();

// Resolve environment: CDK context (-c environment=xxx) or default to preview-<whoami>
const environment: string =
  app.node.tryGetContext('environment') ??
  `preview-${os.userInfo().username}`;

// ── Stacks ──────────────────────────────────────────────────────────────────
const lambdaStack = new LambdaStack(app, `LambdaStack-${environment}`, {
  environment,
  description: `Lambda + API Gateway for synthetic-supabase-app (${environment})`,
});

const frontendStack = new FrontendStack(app, `FrontendStack-${environment}`, {
  environment,
  // Path is relative to where cdk synth runs (infra/), pointing at the Vite dist output
  buildOutputPath: path.join(__dirname, '..', '..', 'dist'),
  apiGatewayDomain: lambdaStack.apiGatewayDomain,
  description: `S3 + CloudFront frontend for synthetic-supabase-app (${environment})`,
});

// FrontendStack depends on LambdaStack for apiGatewayDomain
frontendStack.addDependency(lambdaStack);

// ── Tags ─────────────────────────────────────────────────────────────────────
const stacks = [lambdaStack, frontendStack];
for (const stack of stacks) {
  cdk.Tags.of(stack).add('Project', 'synthetic-supabase-app');
  cdk.Tags.of(stack).add('ManagedBy', 'CDK');
  cdk.Tags.of(stack).add('Environment', environment);
}
