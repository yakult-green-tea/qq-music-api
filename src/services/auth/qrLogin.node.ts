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
  const previous = currentRepository;
  claimRepository(repository, repositoryOwner);
  currentRepository = repository;
  try {
    qrLoginService.configureAuthSessionRepository(repository);
  } finally {
    // 读取失败时登录服务也已经换到新仓库，占用记录跟着它走。
    if (previous && previous !== currentRepository) releaseRepository(previous, repositoryOwner);
  }
};

export default qrLoginService;
