import { createNodeQrLoginService } from './nodeLoginService';
import type { AuthSessionRepository } from './qrLogin';
import { claimRepository, releaseRepository } from './repositoryOwner';

export type { NodeLoginServiceOptions } from './nodeLoginService';
export { createNodeQrLoginService } from './nodeLoginService';

export const qrLoginService = createNodeQrLoginService();

const repositoryOwner = {};
let currentRepository: AuthSessionRepository | undefined;

/**
 * Runtime hook for embedding hosts. Folia calls this immediately after loading the npm package,
 * before the event loop can accept a request, so the singleton used by every controller sees the
 * restored encrypted sessions without exposing credentials through the HTTP surface.
 */
export const configureAuthSessionRepository = (repository: AuthSessionRepository): void => {
  if (currentRepository === repository) return;
  claimRepository(repository, repositoryOwner);
  try {
    qrLoginService.configureAuthSessionRepository(repository);
  } catch (error) {
    releaseRepository(repository, repositoryOwner);
    throw error;
  }
  if (currentRepository) releaseRepository(currentRepository, repositoryOwner);
  currentRepository = repository;
};

export default qrLoginService;
