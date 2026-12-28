import type { AuthSessionRepository } from './qrTypes';

const owners = new WeakMap<AuthSessionRepository, object>();

export const claimRepository = (repository: AuthSessionRepository, owner: object): void => {
  const current = owners.get(repository);
  if (current && current !== owner) throw new Error('会话仓库正在被其他实例使用');
  owners.set(repository, owner);
};

export const releaseRepository = (repository: AuthSessionRepository, owner: object): void => {
  if (owners.get(repository) === owner) owners.delete(repository);
};
