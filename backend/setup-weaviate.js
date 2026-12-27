
import weaviateClient from "./config/weaviate.js";
import { vectors, dataType } from "@weaviate/node";

async function setup() {
  // Purani collection delete hogi
  await weaviateClient.collections.delete(
    "MedhaAIDocuments"
  );

  // Nayi collection with externally supplied vectors
  await weaviateClient.collections.create({
    name: "MedhaAIDocuments",

    vectorizers: vectors.selfProvided(),

    properties: [
      {
        name: "text",
        dataType: dataType.TEXT,
      },
      {
        name: "sessionid",
        dataType: dataType.TEXT,
        indexFilterable: true,
      },
      {
        name: "documentId",
        dataType: dataType.TEXT,
        indexFilterable: true,
      },
      {
        name: "fileHash",
        dataType: dataType.TEXT,
        indexFilterable: true,
      },
    ],
  });

  console.log("MedhaAIDocuments recreated successfully!");

  await weaviateClient.close();
}

setup().catch(console.error);
