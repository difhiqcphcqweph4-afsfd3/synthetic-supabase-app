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
const lambda_stack_js_1 = require("../lib/stacks/lambda-stack.js");
const frontend_stack_js_1 = require("../lib/stacks/frontend-stack.js");
const app = new cdk.App();
// Resolve environment from CDK context or default to preview-<whoami>
const username = os.userInfo().username;
const environment = app.node.tryGetContext('environment') ?? `preview-${username}`;
// Deploy ID for naming resources
const deploymentId = 'synthetic-supabase-app-1780611001';
const lambdaStackId = `${deploymentId}-lambda-${environment}`;
const frontendStackId = `${deploymentId}-frontend-${environment}`;
// Create Lambda stack first (exposes apiGatewayDomain)
const lambdaStack = new lambda_stack_js_1.LambdaStack(app, lambdaStackId, {
    environment,
    description: `Lambda + API Gateway stack for ${deploymentId} (${environment})`,
});
// Create Frontend stack — depends on Lambda for apiGatewayDomain
const frontendStack = new frontend_stack_js_1.FrontendStack(app, frontendStackId, {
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
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5mcmEuanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyJpbmZyYS50cyJdLCJuYW1lcyI6W10sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7QUFDQSxpREFBbUM7QUFDbkMsdUNBQXlCO0FBQ3pCLDJDQUE2QjtBQUM3QixtRUFBNEQ7QUFDNUQsdUVBQWdFO0FBRWhFLE1BQU0sR0FBRyxHQUFHLElBQUksR0FBRyxDQUFDLEdBQUcsRUFBRSxDQUFDO0FBRTFCLHNFQUFzRTtBQUN0RSxNQUFNLFFBQVEsR0FBRyxFQUFFLENBQUMsUUFBUSxFQUFFLENBQUMsUUFBUSxDQUFDO0FBQ3hDLE1BQU0sV0FBVyxHQUNkLEdBQUcsQ0FBQyxJQUFJLENBQUMsYUFBYSxDQUFDLGFBQWEsQ0FBd0IsSUFBSSxXQUFXLFFBQVEsRUFBRSxDQUFDO0FBRXpGLGlDQUFpQztBQUNqQyxNQUFNLFlBQVksR0FBRyxtQ0FBbUMsQ0FBQztBQUN6RCxNQUFNLGFBQWEsR0FBRyxHQUFHLFlBQVksV0FBVyxXQUFXLEVBQUUsQ0FBQztBQUM5RCxNQUFNLGVBQWUsR0FBRyxHQUFHLFlBQVksYUFBYSxXQUFXLEVBQUUsQ0FBQztBQUVsRSx1REFBdUQ7QUFDdkQsTUFBTSxXQUFXLEdBQUcsSUFBSSw2QkFBVyxDQUFDLEdBQUcsRUFBRSxhQUFhLEVBQUU7SUFDdEQsV0FBVztJQUNYLFdBQVcsRUFBRSxrQ0FBa0MsWUFBWSxLQUFLLFdBQVcsR0FBRztDQUMvRSxDQUFDLENBQUM7QUFFSCxpRUFBaUU7QUFDakUsTUFBTSxhQUFhLEdBQUcsSUFBSSxpQ0FBYSxDQUFDLEdBQUcsRUFBRSxlQUFlLEVBQUU7SUFDNUQsV0FBVztJQUNYLGVBQWUsRUFBRSxJQUFJLENBQUMsSUFBSSxDQUFDLFNBQVMsRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLE1BQU0sQ0FBQztJQUN6RCxnQkFBZ0IsRUFBRSxXQUFXLENBQUMsZ0JBQWdCO0lBQzlDLFdBQVcsRUFBRSx3Q0FBd0MsWUFBWSxLQUFLLFdBQVcsR0FBRztDQUNyRixDQUFDLENBQUM7QUFFSCxtQ0FBbUM7QUFDbkMsYUFBYSxDQUFDLGFBQWEsQ0FBQyxXQUFXLENBQUMsQ0FBQztBQUV6QyxrQ0FBa0M7QUFDbEMsTUFBTSxJQUFJLEdBQUc7SUFDWCxPQUFPLEVBQUUsWUFBWTtJQUNyQixTQUFTLEVBQUUsS0FBSztJQUNoQixXQUFXLEVBQUUsV0FBVztDQUN6QixDQUFDO0FBRUYsS0FBSyxNQUFNLENBQUMsR0FBRyxFQUFFLEtBQUssQ0FBQyxJQUFJLE1BQU0sQ0FBQyxPQUFPLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQztJQUNoRCxHQUFHLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQyxHQUFHLENBQUMsQ0FBQyxHQUFHLENBQUMsR0FBRyxFQUFFLEtBQUssQ0FBQyxDQUFDO0FBQ25DLENBQUMiLCJzb3VyY2VzQ29udGVudCI6WyIjIS91c3IvYmluL2VudiBub2RlXG5pbXBvcnQgKiBhcyBjZGsgZnJvbSAnYXdzLWNkay1saWInO1xuaW1wb3J0ICogYXMgb3MgZnJvbSAnb3MnO1xuaW1wb3J0ICogYXMgcGF0aCBmcm9tICdwYXRoJztcbmltcG9ydCB7IExhbWJkYVN0YWNrIH0gZnJvbSAnLi4vbGliL3N0YWNrcy9sYW1iZGEtc3RhY2suanMnO1xuaW1wb3J0IHsgRnJvbnRlbmRTdGFjayB9IGZyb20gJy4uL2xpYi9zdGFja3MvZnJvbnRlbmQtc3RhY2suanMnO1xuXG5jb25zdCBhcHAgPSBuZXcgY2RrLkFwcCgpO1xuXG4vLyBSZXNvbHZlIGVudmlyb25tZW50IGZyb20gQ0RLIGNvbnRleHQgb3IgZGVmYXVsdCB0byBwcmV2aWV3LTx3aG9hbWk+XG5jb25zdCB1c2VybmFtZSA9IG9zLnVzZXJJbmZvKCkudXNlcm5hbWU7XG5jb25zdCBlbnZpcm9ubWVudDogc3RyaW5nID1cbiAgKGFwcC5ub2RlLnRyeUdldENvbnRleHQoJ2Vudmlyb25tZW50JykgYXMgc3RyaW5nIHwgdW5kZWZpbmVkKSA/PyBgcHJldmlldy0ke3VzZXJuYW1lfWA7XG5cbi8vIERlcGxveSBJRCBmb3IgbmFtaW5nIHJlc291cmNlc1xuY29uc3QgZGVwbG95bWVudElkID0gJ3N5bnRoZXRpYy1zdXBhYmFzZS1hcHAtMTc4MDYxMTAwMSc7XG5jb25zdCBsYW1iZGFTdGFja0lkID0gYCR7ZGVwbG95bWVudElkfS1sYW1iZGEtJHtlbnZpcm9ubWVudH1gO1xuY29uc3QgZnJvbnRlbmRTdGFja0lkID0gYCR7ZGVwbG95bWVudElkfS1mcm9udGVuZC0ke2Vudmlyb25tZW50fWA7XG5cbi8vIENyZWF0ZSBMYW1iZGEgc3RhY2sgZmlyc3QgKGV4cG9zZXMgYXBpR2F0ZXdheURvbWFpbilcbmNvbnN0IGxhbWJkYVN0YWNrID0gbmV3IExhbWJkYVN0YWNrKGFwcCwgbGFtYmRhU3RhY2tJZCwge1xuICBlbnZpcm9ubWVudCxcbiAgZGVzY3JpcHRpb246IGBMYW1iZGEgKyBBUEkgR2F0ZXdheSBzdGFjayBmb3IgJHtkZXBsb3ltZW50SWR9ICgke2Vudmlyb25tZW50fSlgLFxufSk7XG5cbi8vIENyZWF0ZSBGcm9udGVuZCBzdGFjayDigJQgZGVwZW5kcyBvbiBMYW1iZGEgZm9yIGFwaUdhdGV3YXlEb21haW5cbmNvbnN0IGZyb250ZW5kU3RhY2sgPSBuZXcgRnJvbnRlbmRTdGFjayhhcHAsIGZyb250ZW5kU3RhY2tJZCwge1xuICBlbnZpcm9ubWVudCxcbiAgYnVpbGRPdXRwdXRQYXRoOiBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnZGlzdCcpLFxuICBhcGlHYXRld2F5RG9tYWluOiBsYW1iZGFTdGFjay5hcGlHYXRld2F5RG9tYWluLFxuICBkZXNjcmlwdGlvbjogYEZyb250ZW5kIChTMyArIENsb3VkRnJvbnQpIHN0YWNrIGZvciAke2RlcGxveW1lbnRJZH0gKCR7ZW52aXJvbm1lbnR9KWAsXG59KTtcblxuLy8gRnJvbnRlbmQgZGVwZW5kcyBvbiBMYW1iZGEgc3RhY2tcbmZyb250ZW5kU3RhY2suYWRkRGVwZW5kZW5jeShsYW1iZGFTdGFjayk7XG5cbi8vIEFwcGx5IGNvbW1vbiB0YWdzIHRvIGFsbCBzdGFja3NcbmNvbnN0IHRhZ3MgPSB7XG4gIFByb2plY3Q6IGRlcGxveW1lbnRJZCxcbiAgTWFuYWdlZEJ5OiAnQ0RLJyxcbiAgRW52aXJvbm1lbnQ6IGVudmlyb25tZW50LFxufTtcblxuZm9yIChjb25zdCBba2V5LCB2YWx1ZV0gb2YgT2JqZWN0LmVudHJpZXModGFncykpIHtcbiAgY2RrLlRhZ3Mub2YoYXBwKS5hZGQoa2V5LCB2YWx1ZSk7XG59XG4iXX0=