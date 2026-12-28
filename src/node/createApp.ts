import path from 'node:path';
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';
import serve from 'koa-static';
import { serverConfig } from '../config';
import {
  API_EXPLORER_INDEX_PATH,
  API_EXPLORER_METADATA_PATH,
  API_EXPLORER_ROUTE_PATH,
  apiExplorerMetadata,
} from '../config/apiExplorer';
import { operationRequestOf } from '../controllers/operation';
import cors from '../middlewares/koa-cors';
import { sharedRoutes } from '../routes/manifest';
import { refusedAccountWrite } from '../routes/operations/writeSafety';
import type { QrLoginService } from '../services/auth/qrLogin';
import { logger } from '../util/logger';
import { sanitizeRequestUrl } from '../util/observability';
import cookie from './cookie';
import router from './router';

// src/node/createApp.ts
// 建一个 Koa 应用：中间件顺序与路由固定，登录服务由调用方给。建应用不监听端口。

export interface AppDependencies {
  service: QrLoginService;
  /** 不给就由每次请求读 `QQ_UNVERIFIED_WRITES_ENABLED`。 */
  unverifiedWritesEnabled?: boolean;
}

const publicDirectory = path.join(__dirname, '../../public');
const isExplorerDebugRequest = (pathName: string): boolean =>
  pathName === API_EXPLORER_ROUTE_PATH ||
  pathName === API_EXPLORER_METADATA_PATH ||
  pathName.startsWith(`${API_EXPLORER_ROUTE_PATH}/`);

const logExplorerRequestDebug = (stage: string, details: Record<string, unknown>): void => {
  logger.debug(`[explorer.server] ${stage}`, details);
};

export const createApp = ({ service, unverifiedWritesEnabled }: AppDependencies): Koa => {
  const app = new Koa();
  app.context.qqLoginService = service;
  app.context.unverifiedWritesEnabled = unverifiedWritesEnabled;

  const privatePaths = new Set(
    sharedRoutes
      .filter((route) => route.strictRequest && route.needsSecret)
      .map((route) => route.path.toLowerCase()),
  );
  const accountWritePaths = new Set(
    sharedRoutes.filter((route) => route.accountWrite).map((route) => route.path.toLowerCase()),
  );
  const parseBody = bodyParser();
  app.use(async function bodyParser(ctx: Koa.Context, next: Koa.Next) {
    const pathName = ctx.path.toLowerCase().replace(/\/$/, '');
    const privateRoute = privatePaths.has(pathName);
    if (privateRoute) ctx.set('Cache-Control', 'private, no-store');
    if (accountWritePaths.has(pathName)) {
      const refused = refusedAccountWrite(operationRequestOf(ctx));
      if (refused) {
        ctx.status = refused.status;
        ctx.body = refused.body;
        return;
      }
    }
    try {
      await parseBody(ctx, next);
    } catch (error) {
      if (privateRoute && error instanceof Error) {
        const failure = error as Error & { headers?: Record<string, string> };
        failure.headers = { ...failure.headers, 'Cache-Control': 'private, no-store' };
      }
      throw error;
    }
  });
  app.use(cookie());
  app.use(async (ctx: Koa.Context, next: Koa.Next) => {
    if (isExplorerDebugRequest(ctx.path)) {
      logExplorerRequestDebug('request-enter', {
        method: ctx.method,
        path: ctx.path,
        url: ctx.url,
      });
    }

    if (ctx.path === API_EXPLORER_ROUTE_PATH) {
      logExplorerRequestDebug('route-redirect', {
        from: ctx.path,
        to: API_EXPLORER_INDEX_PATH,
        method: ctx.method,
      });
      ctx.redirect(API_EXPLORER_INDEX_PATH);
      return;
    }

    if (ctx.path === API_EXPLORER_METADATA_PATH) {
      logExplorerRequestDebug('route-metadata', {
        endpointCount: apiExplorerMetadata.endpoints.length,
        method: ctx.method,
        path: ctx.path,
        type: 'application/json',
      });
      ctx.type = 'application/json';
      ctx.body = apiExplorerMetadata;
      return;
    }

    const requestStartAt = Date.now();
    if (isExplorerDebugRequest(ctx.path)) {
      logExplorerRequestDebug('next-before', {
        method: ctx.method,
        path: ctx.path,
        startedAt: requestStartAt,
      });
    }
    await next();
    if (isExplorerDebugRequest(ctx.path)) {
      logExplorerRequestDebug('next-after', {
        durationMs: Date.now() - requestStartAt,
        method: ctx.method,
        path: ctx.path,
        responseTime: ctx.response.get('X-Response-Time') || `${Date.now() - requestStartAt}ms`,
        status: ctx.status,
      });
    }
  });
  app.use(serve(publicDirectory));

  // logger
  app.use(async (ctx: Koa.Context, next: Koa.Next) => {
    const requestStartAt = Date.now();
    await next();
    const rt = ctx.response.get('X-Response-Time');
    const sanitizedUrl = encodeURI(
      (ctx._matchedRoute ?? sanitizeRequestUrl(ctx.url)).replace(/\?/g, ''),
    ).replace(/%0D|%0A/gi, '');

    if (isExplorerDebugRequest(ctx.path)) {
      logExplorerRequestDebug('request-summary', {
        durationMs: Date.now() - requestStartAt,
        method: ctx.method,
        responseTime: rt || `${Date.now() - requestStartAt}ms`,
        sanitizedUrl,
        status: ctx.status,
      });
    }

    logger.info(`${ctx.method} ${sanitizedUrl} - ${rt}`);
  });

  // cors
  app.use(
    cors({
      origin: '*',
      ...serverConfig.cors,
    }),
  );

  // x-response-time
  app.use(async (ctx: Koa.Context, next: Koa.Next) => {
    const start = Date.now();
    await next();
    const ms = Date.now() - start;
    ctx.set('X-Response-Time', `${ms}ms`);
  });

  app.use(router.routes()).use(router.allowedMethods());
  return app;
};
