import { createNodeQrLoginService } from './nodeLoginService';
import type { AuthSessionRepository } from './qrLogin';

export type { NodeLoginServiceOptions } from './nodeLoginService';
export { createNodeQrLoginService } from './nodeLoginService';

export const qrLoginService = createNodeQrLoginService();

/**
 * Runtime hook for embedding hosts. Folia calls this immediately after loading the npm package,
 * before the event loop can accept a request, so the singleton used by every controller sees the
 * restored encrypted sessions without exposing credentials through the HTTP surface.
 */
export const configureAuthSessionRepository = (repository: AuthSessionRepository): void => {
  qrLoginService.configureAuthSessionRepository(repository);
};

export default qrLoginService;
