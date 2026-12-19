process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://localhost:5432/test';
process.env.REDIS_ENABLED = 'false';
process.env.STORAGE_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-minimum-32-characters-long';
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-minimum-32-characters-long';
