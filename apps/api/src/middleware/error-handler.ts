import type { Request, Response, NextFunction } from "express";

export interface HttpError extends Error {
  statusCode?: number;
  code?: string;
}

const databaseErrorCodes = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ETIMEDOUT",
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_SEQUENCE_TIMEOUT",
  "ER_ACCESS_DENIED_ERROR",
  "ER_DBACCESS_DENIED_ERROR",
  "ER_BAD_DB_ERROR"
]);

type AsyncRouteHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

export function asyncHandler(handler: AsyncRouteHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route not found: ${req.method} ${req.originalUrl}`
    }
  });
}

export function errorHandler(
  err: HttpError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err?.code && databaseErrorCodes.has(err.code)) {
    res.status(503).json({
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Database is currently unavailable. Please try again shortly."
      }
    });
    return;
  }

  const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
  const code = err.code ?? (statusCode >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR");

  // Do not leak stack traces or sensitive details in responses.
  const message =
    statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "An unexpected error occurred."
      : err.message || "An unexpected error occurred.";

  res.status(statusCode).json({
    error: { code, message }
  });
}
