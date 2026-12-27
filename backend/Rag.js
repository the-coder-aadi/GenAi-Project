import dotenv from "dotenv"
dotenv.config()
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";

import weaviateClient from "./config/weaviate.js";
import crypto from "crypto"
import { Filters } from "@weaviate/node";


async function getNomicEmbeddings(texts, taskType) {
  const response = await fetch(
    "https://api-atlas.nomic.ai/v1/embedding/text",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.NOMIC_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "nomic-embed-text-v1.5",
        texts,
        task_type: taskType,
        dimensionality: 768,
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();

    throw new Error(
      `Nomic API error ${response.status}: ${errorText}`
    );
  }

  const data = await response.json();

  return data.embeddings;
}

export async function isDuplicate(sessionid, fileHash) {
  const collection = weaviateClient.collections.use(
    "MedhaAIDocuments"
  );

  const result = await collection.query.fetchObjects({
    filters: Filters.and(
      collection.filter.byProperty("sessionid").equal(sessionid),
      collection.filter.byProperty("fileHash").equal(fileHash)
    ),
    limit: 1,
  });

  return result.objects.length > 0;
}

export async function storedocument(filepath, sessionid, fileHash, documentId) {
  const loder = await new PDFLoader(filepath, { splitPages: false });
  const doc = await loder.load();

  const spliter = await new RecursiveCharacterTextSplitter({
    chunkSize: 500,
    chunkOverlap: 100
  });

  const chunks = await spliter.splitDocuments(doc);

  const batchSize = 20;

  const collection = weaviateClient.collections.use("MedhaAIDocuments");

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);

    const texts = batch.map(
      (chunk) => chunk.pageContent
    );

    const embeddings = await getNomicEmbeddings(
      texts,
      "search_document"
    );

    const objects = [];

    for (let j = 0; j < batch.length; j++) {
      objects.push({
        id: crypto.randomUUID(),

        properties: {
          text: batch[j].pageContent,
          sessionid: sessionid,
          documentId: documentId,
          fileHash: fileHash,
        },

        vectors: embeddings[j],
      });
    }

    const result = await collection.data.insertMany(objects);

    if (result.hasErrors) {
  throw new Error(
    "Weaviate insertion failed: " +
    JSON.stringify(result.errors)
  );
}

    console.log(
      `Stored ${Math.min(i + batch.length, chunks.length)}/${chunks.length} chunks`
    );
  }

  console.log("Embeddings stored in Weaviate!");
}

export async function searchdocuments(
  query,
  sessionid,
  documentId
) {
  const embeddings = await getNomicEmbeddings(
    [query],
    "search_query"
  );

  const vector = embeddings[0];

  const collection = weaviateClient.collections.use(
    "MedhaAIDocuments"
  );

  console.log("sessionid:", sessionid, typeof sessionid);
console.log("documentId:", documentId, Array.isArray(documentId));

  const result = await collection.query.nearVector(vector, {
    limit: 3,

  filters: Filters.and(
  collection.filter.byProperty("sessionid").equal(sessionid),
  Filters.or(
    ...documentId.map((id) =>
      collection.filter.byProperty("documentId").equal(id)
    )
  )
),

    distance: 0.5,
  });

  return result.objects;
}

async function getDocumentChunks(sessionid, documentId) {
  const collection = weaviateClient.collections.use("MedhaAIDocuments");

  const documentIds = Array.isArray(documentId)
    ? documentId
    : [documentId];

  if (documentIds.length === 0) {
    return [];
  }

  const results = await collection.query.fetchObjects({
    filters: Filters.and(
      collection.filter.byProperty("sessionid").equal(sessionid),
      Filters.or(
        ...documentIds.map((id) =>
          collection.filter.byProperty("documentId").equal(id)
        )
      )
    ),
    limit: 1000,
  });

  return results.objects;
}

export async function getSummaryChunks(
  sessionid,
  documentId,
  offset = 0
) {
  const results = await getDocumentChunks(
    sessionid,
    documentId
  );

const totalChunks = results.length;
  const chunks = results.slice(
    offset,
    offset + 2
  );

    return {
    chunks,
    totalChunks
  };
}


export async function deleteDocumentVectors(documentId, sessionid) {
  const collection = weaviateClient.collections.use(
    "MedhaAIDocuments"
  );

  await collection.data.deleteMany(
    Filters.and(
      collection.filter.byProperty("documentId").equal(documentId),
      collection.filter.byProperty("sessionid").equal(sessionid)
    )
  );

  console.log("Document vectors deleted:", {
    documentId,
    sessionid,
  });
}

export async function getquizs(sessionid, documentId) {
  const collection = weaviateClient.collections.use(
    "MedhaAIDocuments"
  );

  const result = await collection.query.fetchObjects({
    limit: 100,

   filters: Filters.and(
  collection.filter.byProperty("sessionid").equal(sessionid),
  Filters.or(
    ...documentId.map((id) =>
      collection.filter.byProperty("documentId").equal(id)
    )
  )
),
  });

  const points = result.objects || [];

  // Har PDF ke chunks alag karo
  const chunksByPdf = {};

  for (const point of points) {
    const pdfId = point.properties.documentId;

    if (!chunksByPdf[pdfId]) {
      chunksByPdf[pdfId] = [];
    }

    chunksByPdf[pdfId].push(point);
  }

  // PDFs ko random order me karo
  const pdfIds = Object.keys(chunksByPdf)
    .sort(() => Math.random() - 0.5);

  const randomChunks = [];

  // Randomly selected PDFs se chunks lo
  while (
    randomChunks.length < 3 &&
    pdfIds.length > 0
  ) {
    const pdfIndex = Math.floor(
      Math.random() * pdfIds.length
    );

    const pdfId = pdfIds[pdfIndex];

    const chunks = chunksByPdf[pdfId];

    if (chunks.length > 0) {
      const randomIndex = Math.floor(
        Math.random() * chunks.length
      );

      randomChunks.push(chunks[randomIndex]);

      // Same chunk dobara nahi
      chunks.splice(randomIndex, 1);
    }

    // Is PDF ke chunks khatam ho gaye
    if (chunks.length === 0) {
      pdfIds.splice(pdfIndex, 1);
    }
  }

  return randomChunks;
}