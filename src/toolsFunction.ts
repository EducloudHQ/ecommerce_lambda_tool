import { Handler } from "aws-lambda";
import { logger, metrics, tracer } from "./powertools/utils";
import {
  DynamoDBClient,
  ScanCommand,
  GetItemCommand,
  PutItemCommand,
  TransactWriteItemsCommand,
} from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { randomUUID } from "crypto";

const productsTable = process.env.PRODUCTS_TABLE_NAME;
const ordersTable = process.env.ORDERS_TABLE_NAME;

const ddbClient = new DynamoDBClient({});

interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  stock: number;
}

interface OrderItem {
  productId: string;
  quantity: number;
}

interface Order {
  id: string;
  customerName: string;
  items: OrderItem[];
  orderDate: string;
  status: "PENDING" | "SHIPPED" | "CANCELLED";
}

const getAllProducts = async (
  lastEvaluatedKey?: Record<string, any>
): Promise<{ products: Product[]; lastEvaluatedKey?: Record<string, any> }> => {
  logger.info("Getting all products");
  const params = {
    TableName: productsTable,
    Limit: 10,
    ExclusiveStartKey: lastEvaluatedKey,
  };

  try {
    const { Items, LastEvaluatedKey } = await ddbClient.send(
      new ScanCommand(params)
    );
    const products = (Items || []).map((item) => unmarshall(item) as Product);
    logger.info(`Found ${products.length} products`);
    return {
      products,
      lastEvaluatedKey: LastEvaluatedKey,
    };
  } catch (error) {
    logger.error("Error getting all products", { error });
    throw error;
  }
};

const getSingleProduct = async (productId: string): Promise<Product | null> => {
  logger.info(`Getting product with id: ${productId}`);
  const params = {
    TableName: productsTable,
    Key: marshall({ id: productId }),
  };

  try {
    const { Item } = await ddbClient.send(new GetItemCommand(params));
    if (!Item) {
      logger.warn(`Product with id: ${productId} not found`);
      return null;
    }
    const product = unmarshall(Item) as Product;
    logger.info("Found product", { product });
    return product;
  } catch (error) {
    logger.error("Error getting single product", { error });
    throw error;
  }
};

const addProduct = async (product: Omit<Product, "id">): Promise<Product> => {
  logger.info("Adding new product", { product });
  const newProduct: Product = {
    id: randomUUID(),
    ...product,
  };

  const params = {
    TableName: productsTable,
    Item: marshall(newProduct),
  };

  try {
    await ddbClient.send(new PutItemCommand(params));
    logger.info("Product added successfully", { newProduct });
    return newProduct;
  } catch (error) {
    logger.error("Error adding product", { error });
    throw error;
  }
};

const getOrder = async (orderId: string): Promise<Order | null> => {
  logger.info(`Getting order with id: ${orderId}`);
  const params = {
    TableName: ordersTable,
    Key: marshall({ id: orderId }),
  };

  try {
    const { Item } = await ddbClient.send(new GetItemCommand(params));
    if (!Item) {
      logger.warn(`Order with id: ${orderId} not found`);
      return null;
    }
    const order = unmarshall(Item) as Order;
    logger.info("Found order", { order });
    return order;
  } catch (error) {
    logger.error("Error getting order", { error });
    throw error;
  }
};

const placeOrder = async (
  order: Omit<Order, "id" | "orderDate" | "status">
): Promise<Order> => {
  logger.info("Placing new order", { order });
  const newOrder: Order = {
    id: randomUUID(),
    ...order,
    orderDate: new Date().toISOString(),
    status: "PENDING",
  };

  const transactionItems = [
    {
      Put: {
        TableName: ordersTable,
        Item: marshall(newOrder),
      },
    },
    ...newOrder.items.map((item) => ({
      Update: {
        TableName: productsTable,
        Key: marshall({ id: item.productId }),
        UpdateExpression: "SET stock = stock - :quantity",
        ExpressionAttributeValues: marshall({
          ":quantity": item.quantity,
        }),
        ConditionExpression: "attribute_exists(id) AND stock >= :quantity",
      },
    })),
  ];

  try {
    await ddbClient.send(
      new TransactWriteItemsCommand({ TransactItems: transactionItems })
    );
    logger.info("Order placed successfully", { newOrder });
    return newOrder;
  } catch (error) {
    logger.error("Error placing order", { error });
    if (
      error instanceof Error &&
      error.name === "TransactionCanceledException"
    ) {
      logger.error(
        "Transaction failed. One of the reasons could be insufficient stock."
      );
    }
    throw error;
  }
};

export const handler: Handler = async (event, context) => {
  logger.info("received lambda event", { event });
  logger.info("received lambda context", { context });

  const toolName = context.clientContext!.custom.bedrockAgentCoreToolName;
  const parameters = event;

  const delimiter = "___";

  let convertedToolName = toolName;

  if (convertedToolName.includes(delimiter)) {
    convertedToolName = convertedToolName.substring(
      convertedToolName.indexOf(delimiter) + delimiter.length
    );
  }

  logger.info(`Converted toolName: , ${convertedToolName}`);

  logger.info(`Executing tool: ${toolName}`, { parameters });

  let result: any;

  try {
    switch (convertedToolName) {
      case "get_all_products_tool":
        result = await getAllProducts(parameters?.lastEvaluatedKey);
        break;
      case "get_single_product_tool":
        result = await getSingleProduct(parameters.productId);
        break;
      case "add_product_tool":
        result = await addProduct(parameters.product);
        break;
      case "get_order_tool":
        result = await getOrder(parameters.orderId);
        break;
      case "place_order_tool":
        result = await placeOrder(parameters.order);
        break;
      default:
        throw new Error(`Unknown tool: ${toolName}`);
    }
    return {
      statusCode: 200,
      body: JSON.stringify(result),
    };
  } catch (error) {
    logger.error("Error executing tool", { error });
    return {
      statusCode: 500,
      body: JSON.stringify({ message: "Error executing tool" }),
    };
  }
};
