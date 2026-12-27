import "dotenv/config";
import weaviate from "@weaviate/node";

const client = await weaviate.connectToWeaviateCloud(
  process.env.WEAVIATE_URL,
  {
    authCredentials: new weaviate.ApiKey(
      process.env.WEAVIATE_API_KEY
    ),
  }
);
console.log("Weaviate connected successfully!");
export default client