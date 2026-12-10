import { createDb } from "../../infrastructure/db/client";
import { createD1TransactionStorage } from "../transactions/transaction.d1";
import type { IosCaptureOptions } from "./ios-capture.routes";
import { createD1DeviceStorage } from "./ios-device.d1";

// Only the Worker adapter that owns verified session authentication should
// enable this feature. Device ingestion selects the owner's transaction port.
export function createD1IosCapture(
  database: D1Database,
  authenticateSession: IosCaptureOptions["authenticateSession"],
): IosCaptureOptions {
  const db = createDb(database);
  return {
    devices: createD1DeviceStorage(database),
    transactionsForOwner: (owner) => createD1TransactionStorage(db, owner),
    authenticateSession,
  };
}
