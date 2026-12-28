import { Queue, Worker, QueueEvents } from "bullmq";
import { getRedisConnection } from "../config/redis.js";

const QUEUE_NAME = "email-sending";

let queue = null;
let worker = null;
let queueEvents = null;

export function getEmailQueue() {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5000
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 }
      }
    });
  }
  return queue;
}

export function getQueueEvents() {
  if (!queueEvents) {
    queueEvents = new QueueEvents(QUEUE_NAME, {
      connection: getRedisConnection()
    });
  }
  return queueEvents;
}

/**
 * Add a single email job to the queue
 */
export async function addEmailJob(data, options = {}) {
  const q = getEmailQueue();
  return q.add("send-email", data, {
    priority: options.priority || 5,
    delay: options.delay || 0,
    ...options
  });
}

/**
 * Add a batch of email jobs
 */
export async function addEmailBatch(jobs) {
  const q = getEmailQueue();
  const bulkJobs = jobs.map((job) => ({
    name: "send-email",
    data: job.data,
    opts: {
      priority: job.priority || 5,
      delay: job.delay || 0,
      jobId: job.jobId
    }
  }));
  return q.addBulk(bulkJobs);
}

/**
 * Get queue metrics
 */
export async function getQueueMetrics() {
  const q = getEmailQueue();
  const [waiting, active, completed, failed, delayed] = await Promise.all([
    q.getWaitingCount(),
    q.getActiveCount(),
    q.getCompletedCount(),
    q.getFailedCount(),
    q.getDelayedCount()
  ]);
  return { waiting, active, completed, failed, delayed };
}

/**
 * Pause the queue
 */
export async function pauseQueue() {
  const q = getEmailQueue();
  await q.pause();
}

/**
 * Resume the queue
 */
export async function resumeQueue() {
  const q = getEmailQueue();
  await q.resume();
}

/**
 * Remove all jobs for a specific campaign
 */
export async function removeCampaignJobs(campaignId) {
  const q = getEmailQueue();
  const delayed = await q.getDelayed();
  const waiting = await q.getWaiting();

  const toRemove = [...delayed, ...waiting].filter(
    (job) => job.data.campaignId === campaignId
  );

  await Promise.all(toRemove.map((job) => job.remove()));
  return toRemove.length;
}
