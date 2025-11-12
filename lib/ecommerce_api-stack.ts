import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import {
  Table,
  AttributeType,
  BillingMode,
  ProjectionType,
  StreamViewType,
} from "aws-cdk-lib/aws-dynamodb";
import * as logs from "aws-cdk-lib/aws-logs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { aws_lambda, aws_logs, RemovalPolicy } from "aws-cdk-lib";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
const DEFAULT_LAMBDA_MEMORY_SIZE = 256;

/**
 * Common environment variables for Lambda functions
 */
export const COMMON_LAMBDA_ENV_VARS = {
  POWERTOOLS_SERVICE_NAME: "tools-lambda-function",
  POWERTOOLS_LOGGER_LOG_LEVEL: "WARN",
  POWERTOOLS_LOGGER_SAMPLE_RATE: "0.01",
  POWERTOOLS_LOGGER_LOG_EVENT: "true",
  POWERTOOLS_METRICS_NAMESPACE: "ToolsLambdaFunction",
};
export class EcommerceApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const tableItems = new Table(this, "EcommerceTableItems", {
      partitionKey: { name: "PK", type: AttributeType.STRING },
      sortKey: { name: "SK", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const ordersTable = new Table(this, "OrdersTableItems", {
      partitionKey: { name: "id", type: AttributeType.STRING },

      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const createToolsFunctionLogs = new logs.LogGroup(
      this,
      "CreateToolsFunctionLogs",
      {
        retention: logs.RetentionDays.ONE_WEEK,
      }
    );

    // Create Lambda function
    const toolsLambdaFunction = new NodejsFunction(
      this,
      "ToolsLambdaFunction",
      {
        entry: "./src/toolsFunction.ts",
        handler: "handler",
        runtime: lambda.Runtime.NODEJS_20_X,
        memorySize: DEFAULT_LAMBDA_MEMORY_SIZE,
        logGroup: createToolsFunctionLogs,
        tracing: lambda.Tracing.ACTIVE,
        environment: {
          ...COMMON_LAMBDA_ENV_VARS,
          PRODUCTS_TABLE_NAME: tableItems.tableName,
          ORDERS_TABLE_NAME: ordersTable.tableName,
        },
        bundling: {
          minify: true,
          sourceMap: true,
        },
      }
    );

    tableItems.grantReadWriteData(toolsLambdaFunction);
    ordersTable.grantReadWriteData(toolsLambdaFunction);

    // Output the Lambda Function ARN
    new cdk.CfnOutput(this, "ToolsLambdaFunctionARN", {
      value: toolsLambdaFunction.functionArn,
      description: "The ARN for the Lambda Function",
    });
  }
}
