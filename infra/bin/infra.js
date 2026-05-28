#!/usr/bin/env node
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const cdk = __importStar(require("aws-cdk-lib"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const lambda_stack_1 = require("../lib/stacks/lambda-stack");
const frontend_stack_1 = require("../lib/stacks/frontend-stack");
const app = new cdk.App();
// Resolve environment from CDK context, or default to preview-<whoami>
const environment = app.node.tryGetContext('environment') ?? `preview-${os.userInfo().username}`;
// Project / naming config
const projectName = 'synthetic-supabase-app';
const commonTags = {
    Project: projectName,
    ManagedBy: 'CDK',
    Environment: environment,
};
// --- Lambda Stack (API Gateway + Lambda functions) ---
const lambdaStack = new lambda_stack_1.LambdaStack(app, `${projectName}-lambda-${environment}`, {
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
const frontendStack = new frontend_stack_1.FrontendStack(app, `${projectName}-frontend-${environment}`, {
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
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5mcmEuanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyJpbmZyYS50cyJdLCJuYW1lcyI6W10sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7QUFDQSxpREFBbUM7QUFDbkMsdUNBQXlCO0FBQ3pCLDJDQUE2QjtBQUM3Qiw2REFBeUQ7QUFDekQsaUVBQTZEO0FBRTdELE1BQU0sR0FBRyxHQUFHLElBQUksR0FBRyxDQUFDLEdBQUcsRUFBRSxDQUFDO0FBRTFCLHVFQUF1RTtBQUN2RSxNQUFNLFdBQVcsR0FDZixHQUFHLENBQUMsSUFBSSxDQUFDLGFBQWEsQ0FBQyxhQUFhLENBQUMsSUFBSSxXQUFXLEVBQUUsQ0FBQyxRQUFRLEVBQUUsQ0FBQyxRQUFRLEVBQUUsQ0FBQztBQUUvRSwwQkFBMEI7QUFDMUIsTUFBTSxXQUFXLEdBQUcsd0JBQXdCLENBQUM7QUFDN0MsTUFBTSxVQUFVLEdBQTJCO0lBQ3pDLE9BQU8sRUFBRSxXQUFXO0lBQ3BCLFNBQVMsRUFBRSxLQUFLO0lBQ2hCLFdBQVcsRUFBRSxXQUFXO0NBQ3pCLENBQUM7QUFFRix3REFBd0Q7QUFDeEQsTUFBTSxXQUFXLEdBQUcsSUFBSSwwQkFBVyxDQUFDLEdBQUcsRUFBRSxHQUFHLFdBQVcsV0FBVyxXQUFXLEVBQUUsRUFBRTtJQUMvRSxXQUFXO0lBQ1gsR0FBRyxFQUFFO1FBQ0gsT0FBTyxFQUFFLE9BQU8sQ0FBQyxHQUFHLENBQUMsbUJBQW1CO1FBQ3hDLE1BQU0sRUFBRSxPQUFPLENBQUMsR0FBRyxDQUFDLGtCQUFrQixJQUFJLFdBQVc7S0FDdEQ7Q0FDRixDQUFDLENBQUM7QUFFSCxHQUFHLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQyxXQUFXLENBQUMsQ0FBQyxHQUFHLENBQUMsU0FBUyxFQUFFLFVBQVUsQ0FBQyxTQUFTLENBQUMsQ0FBQyxDQUFDO0FBQy9ELEdBQUcsQ0FBQyxJQUFJLENBQUMsRUFBRSxDQUFDLFdBQVcsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxXQUFXLEVBQUUsVUFBVSxDQUFDLFdBQVcsQ0FBQyxDQUFDLENBQUM7QUFDbkUsR0FBRyxDQUFDLElBQUksQ0FBQyxFQUFFLENBQUMsV0FBVyxDQUFDLENBQUMsR0FBRyxDQUFDLGFBQWEsRUFBRSxVQUFVLENBQUMsYUFBYSxDQUFDLENBQUMsQ0FBQztBQUV2RSx5RUFBeUU7QUFDekUsTUFBTSxhQUFhLEdBQUcsSUFBSSw4QkFBYSxDQUFDLEdBQUcsRUFBRSxHQUFHLFdBQVcsYUFBYSxXQUFXLEVBQUUsRUFBRTtJQUNyRixXQUFXO0lBQ1gsZUFBZSxFQUFFLElBQUksQ0FBQyxJQUFJLENBQUMsU0FBUyxFQUFFLElBQUksRUFBRSxJQUFJLEVBQUUsTUFBTSxDQUFDO0lBQ3pELGdCQUFnQixFQUFFLFdBQVcsQ0FBQyxnQkFBZ0I7SUFDOUMsR0FBRyxFQUFFO1FBQ0gsT0FBTyxFQUFFLE9BQU8sQ0FBQyxHQUFHLENBQUMsbUJBQW1CO1FBQ3hDLE1BQU0sRUFBRSxPQUFPLENBQUMsR0FBRyxDQUFDLGtCQUFrQixJQUFJLFdBQVc7S0FDdEQ7Q0FDRixDQUFDLENBQUM7QUFFSCw4REFBOEQ7QUFDOUQsYUFBYSxDQUFDLGFBQWEsQ0FBQyxXQUFXLENBQUMsQ0FBQztBQUV6QyxHQUFHLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQyxhQUFhLENBQUMsQ0FBQyxHQUFHLENBQUMsU0FBUyxFQUFFLFVBQVUsQ0FBQyxTQUFTLENBQUMsQ0FBQyxDQUFDO0FBQ2pFLEdBQUcsQ0FBQyxJQUFJLENBQUMsRUFBRSxDQUFDLGFBQWEsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxXQUFXLEVBQUUsVUFBVSxDQUFDLFdBQVcsQ0FBQyxDQUFDLENBQUM7QUFDckUsR0FBRyxDQUFDLElBQUksQ0FBQyxFQUFFLENBQUMsYUFBYSxDQUFDLENBQUMsR0FBRyxDQUFDLGFBQWEsRUFBRSxVQUFVLENBQUMsYUFBYSxDQUFDLENBQUMsQ0FBQyIsInNvdXJjZXNDb250ZW50IjpbIiMhL3Vzci9iaW4vZW52IG5vZGVcbmltcG9ydCAqIGFzIGNkayBmcm9tICdhd3MtY2RrLWxpYic7XG5pbXBvcnQgKiBhcyBvcyBmcm9tICdvcyc7XG5pbXBvcnQgKiBhcyBwYXRoIGZyb20gJ3BhdGgnO1xuaW1wb3J0IHsgTGFtYmRhU3RhY2sgfSBmcm9tICcuLi9saWIvc3RhY2tzL2xhbWJkYS1zdGFjayc7XG5pbXBvcnQgeyBGcm9udGVuZFN0YWNrIH0gZnJvbSAnLi4vbGliL3N0YWNrcy9mcm9udGVuZC1zdGFjayc7XG5cbmNvbnN0IGFwcCA9IG5ldyBjZGsuQXBwKCk7XG5cbi8vIFJlc29sdmUgZW52aXJvbm1lbnQgZnJvbSBDREsgY29udGV4dCwgb3IgZGVmYXVsdCB0byBwcmV2aWV3LTx3aG9hbWk+XG5jb25zdCBlbnZpcm9ubWVudDogc3RyaW5nID1cbiAgYXBwLm5vZGUudHJ5R2V0Q29udGV4dCgnZW52aXJvbm1lbnQnKSA/PyBgcHJldmlldy0ke29zLnVzZXJJbmZvKCkudXNlcm5hbWV9YDtcblxuLy8gUHJvamVjdCAvIG5hbWluZyBjb25maWdcbmNvbnN0IHByb2plY3ROYW1lID0gJ3N5bnRoZXRpYy1zdXBhYmFzZS1hcHAnO1xuY29uc3QgY29tbW9uVGFnczogUmVjb3JkPHN0cmluZywgc3RyaW5nPiA9IHtcbiAgUHJvamVjdDogcHJvamVjdE5hbWUsXG4gIE1hbmFnZWRCeTogJ0NESycsXG4gIEVudmlyb25tZW50OiBlbnZpcm9ubWVudCxcbn07XG5cbi8vIC0tLSBMYW1iZGEgU3RhY2sgKEFQSSBHYXRld2F5ICsgTGFtYmRhIGZ1bmN0aW9ucykgLS0tXG5jb25zdCBsYW1iZGFTdGFjayA9IG5ldyBMYW1iZGFTdGFjayhhcHAsIGAke3Byb2plY3ROYW1lfS1sYW1iZGEtJHtlbnZpcm9ubWVudH1gLCB7XG4gIGVudmlyb25tZW50LFxuICBlbnY6IHtcbiAgICBhY2NvdW50OiBwcm9jZXNzLmVudi5DREtfREVGQVVMVF9BQ0NPVU5ULFxuICAgIHJlZ2lvbjogcHJvY2Vzcy5lbnYuQ0RLX0RFRkFVTFRfUkVHSU9OID8/ICd1cy1lYXN0LTEnLFxuICB9LFxufSk7XG5cbmNkay5UYWdzLm9mKGxhbWJkYVN0YWNrKS5hZGQoJ1Byb2plY3QnLCBjb21tb25UYWdzWydQcm9qZWN0J10pO1xuY2RrLlRhZ3Mub2YobGFtYmRhU3RhY2spLmFkZCgnTWFuYWdlZEJ5JywgY29tbW9uVGFnc1snTWFuYWdlZEJ5J10pO1xuY2RrLlRhZ3Mub2YobGFtYmRhU3RhY2spLmFkZCgnRW52aXJvbm1lbnQnLCBjb21tb25UYWdzWydFbnZpcm9ubWVudCddKTtcblxuLy8gLS0tIEZyb250ZW5kIFN0YWNrIChTMyArIENsb3VkRnJvbnQgKyAvYXBpLyogcHJveHkgdG8gQVBJIEdhdGV3YXkpIC0tLVxuY29uc3QgZnJvbnRlbmRTdGFjayA9IG5ldyBGcm9udGVuZFN0YWNrKGFwcCwgYCR7cHJvamVjdE5hbWV9LWZyb250ZW5kLSR7ZW52aXJvbm1lbnR9YCwge1xuICBlbnZpcm9ubWVudCxcbiAgYnVpbGRPdXRwdXRQYXRoOiBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnZGlzdCcpLFxuICBhcGlHYXRld2F5RG9tYWluOiBsYW1iZGFTdGFjay5hcGlHYXRld2F5RG9tYWluLFxuICBlbnY6IHtcbiAgICBhY2NvdW50OiBwcm9jZXNzLmVudi5DREtfREVGQVVMVF9BQ0NPVU5ULFxuICAgIHJlZ2lvbjogcHJvY2Vzcy5lbnYuQ0RLX0RFRkFVTFRfUkVHSU9OID8/ICd1cy1lYXN0LTEnLFxuICB9LFxufSk7XG5cbi8vIEZyb250ZW5kIGRlcGVuZHMgb24gTGFtYmRhIHN0YWNrIGZvciB0aGUgQVBJIEdhdGV3YXkgZG9tYWluXG5mcm9udGVuZFN0YWNrLmFkZERlcGVuZGVuY3kobGFtYmRhU3RhY2spO1xuXG5jZGsuVGFncy5vZihmcm9udGVuZFN0YWNrKS5hZGQoJ1Byb2plY3QnLCBjb21tb25UYWdzWydQcm9qZWN0J10pO1xuY2RrLlRhZ3Mub2YoZnJvbnRlbmRTdGFjaykuYWRkKCdNYW5hZ2VkQnknLCBjb21tb25UYWdzWydNYW5hZ2VkQnknXSk7XG5jZGsuVGFncy5vZihmcm9udGVuZFN0YWNrKS5hZGQoJ0Vudmlyb25tZW50JywgY29tbW9uVGFnc1snRW52aXJvbm1lbnQnXSk7XG4iXX0=