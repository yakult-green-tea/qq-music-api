type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const levelWeight: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 50,
};

const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);

const resolveLogLevel = (): LogLevel => {
  const envLevel = process.env.LOG_LEVEL?.toLowerCase() as LogLevel | undefined;

  if (envLevel && envLevel in levelWeight) {
    return envLevel;
  }

  return isTestEnv ? 'error' : 'info';
};

const activeLevel = resolveLogLevel();

const shouldLog = (level: LogLevel): boolean => levelWeight[level] >= levelWeight[activeLevel];

type LogSink = (level: keyof typeof logger, args: readonly unknown[]) => void;
const sinks = new Set<LogSink>();

/** 旁听日志，不受 `LOG_LEVEL` 影响，日志照常输出。返回取消函数。 */
export const addLogSink = (sink: LogSink): (() => void) => {
  sinks.add(sink);
  return () => {
    sinks.delete(sink);
  };
};

const write =
  (level: 'debug' | 'info' | 'warn' | 'error', method: 'log' | 'warn' | 'error') =>
  (...args: unknown[]): void => {
    for (const sink of sinks) {
      try {
        sink(level, args);
      } catch {
        // 旁听的出错不影响写日志的那一方。
      }
    }
    if (shouldLog(level)) {
      console[method](...args);
    }
  };

export const logger = {
  debug: write('debug', 'log'),
  info: write('info', 'log'),
  warn: write('warn', 'warn'),
  error: write('error', 'error'),
};

export const loggerState = {
  isTestEnv,
  level: activeLevel,
};
