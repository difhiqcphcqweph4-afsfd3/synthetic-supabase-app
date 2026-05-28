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
// Resolve environment: CDK context (-c environment=xxx) or default to preview-<whoami>
const environment = app.node.tryGetContext('environment') ??
    `preview-${os.userInfo().username}`;
// ── Stacks ──────────────────────────────────────────────────────────────────
const lambdaStack = new lambda_stack_js_1.LambdaStack(app, `LambdaStack-${environment}`, {
    environment,
    description: `Lambda + API Gateway for synthetic-supabase-app (${environment})`,
});
const frontendStack = new frontend_stack_js_1.FrontendStack(app, `FrontendStack-${environment}`, {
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
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaW5mcmEuanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyJpbmZyYS50cyJdLCJuYW1lcyI6W10sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7QUFDQSxpREFBbUM7QUFDbkMsdUNBQXlCO0FBQ3pCLDJDQUE2QjtBQUM3QixtRUFBNEQ7QUFDNUQsdUVBQWdFO0FBRWhFLE1BQU0sR0FBRyxHQUFHLElBQUksR0FBRyxDQUFDLEdBQUcsRUFBRSxDQUFDO0FBRTFCLHVGQUF1RjtBQUN2RixNQUFNLFdBQVcsR0FDZixHQUFHLENBQUMsSUFBSSxDQUFDLGFBQWEsQ0FBQyxhQUFhLENBQUM7SUFDckMsV0FBVyxFQUFFLENBQUMsUUFBUSxFQUFFLENBQUMsUUFBUSxFQUFFLENBQUM7QUFFdEMsK0VBQStFO0FBQy9FLE1BQU0sV0FBVyxHQUFHLElBQUksNkJBQVcsQ0FBQyxHQUFHLEVBQUUsZUFBZSxXQUFXLEVBQUUsRUFBRTtJQUNyRSxXQUFXO0lBQ1gsV0FBVyxFQUFFLG9EQUFvRCxXQUFXLEdBQUc7Q0FDaEYsQ0FBQyxDQUFDO0FBRUgsTUFBTSxhQUFhLEdBQUcsSUFBSSxpQ0FBYSxDQUFDLEdBQUcsRUFBRSxpQkFBaUIsV0FBVyxFQUFFLEVBQUU7SUFDM0UsV0FBVztJQUNYLHNGQUFzRjtJQUN0RixlQUFlLEVBQUUsSUFBSSxDQUFDLElBQUksQ0FBQyxTQUFTLEVBQUUsSUFBSSxFQUFFLElBQUksRUFBRSxNQUFNLENBQUM7SUFDekQsZ0JBQWdCLEVBQUUsV0FBVyxDQUFDLGdCQUFnQjtJQUM5QyxXQUFXLEVBQUUsd0RBQXdELFdBQVcsR0FBRztDQUNwRixDQUFDLENBQUM7QUFFSCw0REFBNEQ7QUFDNUQsYUFBYSxDQUFDLGFBQWEsQ0FBQyxXQUFXLENBQUMsQ0FBQztBQUV6QyxnRkFBZ0Y7QUFDaEYsTUFBTSxNQUFNLEdBQUcsQ0FBQyxXQUFXLEVBQUUsYUFBYSxDQUFDLENBQUM7QUFDNUMsS0FBSyxNQUFNLEtBQUssSUFBSSxNQUFNLEVBQUUsQ0FBQztJQUMzQixHQUFHLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQyxLQUFLLENBQUMsQ0FBQyxHQUFHLENBQUMsU0FBUyxFQUFFLHdCQUF3QixDQUFDLENBQUM7SUFDNUQsR0FBRyxDQUFDLElBQUksQ0FBQyxFQUFFLENBQUMsS0FBSyxDQUFDLENBQUMsR0FBRyxDQUFDLFdBQVcsRUFBRSxLQUFLLENBQUMsQ0FBQztJQUMzQyxHQUFHLENBQUMsSUFBSSxDQUFDLEVBQUUsQ0FBQyxLQUFLLENBQUMsQ0FBQyxHQUFHLENBQUMsYUFBYSxFQUFFLFdBQVcsQ0FBQyxDQUFDO0FBQ3JELENBQUMiLCJzb3VyY2VzQ29udGVudCI6WyIjIS91c3IvYmluL2VudiBub2RlXG5pbXBvcnQgKiBhcyBjZGsgZnJvbSAnYXdzLWNkay1saWInO1xuaW1wb3J0ICogYXMgb3MgZnJvbSAnb3MnO1xuaW1wb3J0ICogYXMgcGF0aCBmcm9tICdwYXRoJztcbmltcG9ydCB7IExhbWJkYVN0YWNrIH0gZnJvbSAnLi4vbGliL3N0YWNrcy9sYW1iZGEtc3RhY2suanMnO1xuaW1wb3J0IHsgRnJvbnRlbmRTdGFjayB9IGZyb20gJy4uL2xpYi9zdGFja3MvZnJvbnRlbmQtc3RhY2suanMnO1xuXG5jb25zdCBhcHAgPSBuZXcgY2RrLkFwcCgpO1xuXG4vLyBSZXNvbHZlIGVudmlyb25tZW50OiBDREsgY29udGV4dCAoLWMgZW52aXJvbm1lbnQ9eHh4KSBvciBkZWZhdWx0IHRvIHByZXZpZXctPHdob2FtaT5cbmNvbnN0IGVudmlyb25tZW50OiBzdHJpbmcgPVxuICBhcHAubm9kZS50cnlHZXRDb250ZXh0KCdlbnZpcm9ubWVudCcpID8/XG4gIGBwcmV2aWV3LSR7b3MudXNlckluZm8oKS51c2VybmFtZX1gO1xuXG4vLyDilIDilIAgU3RhY2tzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxuY29uc3QgbGFtYmRhU3RhY2sgPSBuZXcgTGFtYmRhU3RhY2soYXBwLCBgTGFtYmRhU3RhY2stJHtlbnZpcm9ubWVudH1gLCB7XG4gIGVudmlyb25tZW50LFxuICBkZXNjcmlwdGlvbjogYExhbWJkYSArIEFQSSBHYXRld2F5IGZvciBzeW50aGV0aWMtc3VwYWJhc2UtYXBwICgke2Vudmlyb25tZW50fSlgLFxufSk7XG5cbmNvbnN0IGZyb250ZW5kU3RhY2sgPSBuZXcgRnJvbnRlbmRTdGFjayhhcHAsIGBGcm9udGVuZFN0YWNrLSR7ZW52aXJvbm1lbnR9YCwge1xuICBlbnZpcm9ubWVudCxcbiAgLy8gUGF0aCBpcyByZWxhdGl2ZSB0byB3aGVyZSBjZGsgc3ludGggcnVucyAoaW5mcmEvKSwgcG9pbnRpbmcgYXQgdGhlIFZpdGUgZGlzdCBvdXRwdXRcbiAgYnVpbGRPdXRwdXRQYXRoOiBwYXRoLmpvaW4oX19kaXJuYW1lLCAnLi4nLCAnLi4nLCAnZGlzdCcpLFxuICBhcGlHYXRld2F5RG9tYWluOiBsYW1iZGFTdGFjay5hcGlHYXRld2F5RG9tYWluLFxuICBkZXNjcmlwdGlvbjogYFMzICsgQ2xvdWRGcm9udCBmcm9udGVuZCBmb3Igc3ludGhldGljLXN1cGFiYXNlLWFwcCAoJHtlbnZpcm9ubWVudH0pYCxcbn0pO1xuXG4vLyBGcm9udGVuZFN0YWNrIGRlcGVuZHMgb24gTGFtYmRhU3RhY2sgZm9yIGFwaUdhdGV3YXlEb21haW5cbmZyb250ZW5kU3RhY2suYWRkRGVwZW5kZW5jeShsYW1iZGFTdGFjayk7XG5cbi8vIOKUgOKUgCBUYWdzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxuY29uc3Qgc3RhY2tzID0gW2xhbWJkYVN0YWNrLCBmcm9udGVuZFN0YWNrXTtcbmZvciAoY29uc3Qgc3RhY2sgb2Ygc3RhY2tzKSB7XG4gIGNkay5UYWdzLm9mKHN0YWNrKS5hZGQoJ1Byb2plY3QnLCAnc3ludGhldGljLXN1cGFiYXNlLWFwcCcpO1xuICBjZGsuVGFncy5vZihzdGFjaykuYWRkKCdNYW5hZ2VkQnknLCAnQ0RLJyk7XG4gIGNkay5UYWdzLm9mKHN0YWNrKS5hZGQoJ0Vudmlyb25tZW50JywgZW52aXJvbm1lbnQpO1xufVxuIl19