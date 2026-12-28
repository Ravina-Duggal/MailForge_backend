import fs from "fs";
import path from "path";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";

/**
 * Storage Service — Abstraction layer for file storage.
 * 
 * Supports two backends:
 * - "local" — stores files on disk (default, free)
 * - "s3" — stores files in any S3-compatible service (AWS S3, Cloudflare R2, MinIO, Backblaze B2)
 * 
 * Switch by setting STORAGE_BACKEND=s3 in .env
 * For local dev with S3 compatibility, run MinIO via Docker.
 */

let s3Client = null;

function getS3Client() {
  if (!s3Client) {
    s3Client = new S3Client({
      region: env.storage.region || "auto",
      endpoint: env.storage.endpoint || undefined,
      credentials: {
        accessKeyId: env.storage.accessKeyId,
        secretAccessKey: env.storage.secretAccessKey
      },
      forcePathStyle: true // Required for MinIO / non-AWS S3
    });
  }
  return s3Client;
}

/**
 * Upload a file
 * @param {Object} opts
 * @param {Buffer|Stream} opts.body - File content
 * @param {string} opts.key - Storage key (e.g., "resumes/user123/file.pdf")
 * @param {string} opts.contentType - MIME type
 * @param {string} [opts.localFallbackPath] - For local storage, full disk path
 * @returns {Object} { key, url, backend }
 */
export async function uploadFile({ body, key, contentType, localFallbackPath }) {
  if (env.storage.backend === "s3") {
    const client = getS3Client();
    await client.send(new PutObjectCommand({
      Bucket: env.storage.bucket,
      Key: key,
      Body: body,
      ContentType: contentType
    }));

    const url = env.storage.publicUrl
      ? `${env.storage.publicUrl}/${key}`
      : `${env.storage.endpoint}/${env.storage.bucket}/${key}`;

    return { key, url, backend: "s3" };
  }

  // Local storage fallback
  const filePath = localFallbackPath || path.join("uploads", key);
  const dir = path.dirname(filePath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (Buffer.isBuffer(body)) {
    fs.writeFileSync(filePath, body);
  } else if (body?.pipe) {
    // Stream
    const writeStream = fs.createWriteStream(filePath);
    await new Promise((resolve, reject) => {
      body.pipe(writeStream);
      writeStream.on("finish", resolve);
      writeStream.on("error", reject);
    });
  }

  return { key, path: filePath, backend: "local" };
}

/**
 * Get a readable stream for a file
 * @param {string} key - Storage key
 * @param {string} [localPath] - For local files, the disk path
 * @returns {Stream}
 */
export async function getFileStream(key, localPath) {
  if (env.storage.backend === "s3") {
    const client = getS3Client();
    const response = await client.send(new GetObjectCommand({
      Bucket: env.storage.bucket,
      Key: key
    }));
    return response.Body;
  }

  // Local
  const filePath = localPath || path.join("uploads", key);
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  return fs.createReadStream(filePath);
}

/**
 * Delete a file
 * @param {string} key - Storage key
 * @param {string} [localPath] - For local files
 */
export async function deleteFile(key, localPath) {
  if (env.storage.backend === "s3") {
    const client = getS3Client();
    await client.send(new DeleteObjectCommand({
      Bucket: env.storage.bucket,
      Key: key
    }));
    return;
  }

  // Local
  const filePath = localPath || path.join("uploads", key);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

/**
 * Get a public URL for a file
 */
export function getFileUrl(key, localPath) {
  if (env.storage.backend === "s3") {
    if (env.storage.publicUrl) {
      return `${env.storage.publicUrl}/${key}`;
    }
    return `${env.storage.endpoint}/${env.storage.bucket}/${key}`;
  }

  // Local — served via express.static or direct path
  return `/${localPath || `uploads/${key}`}`;
}
