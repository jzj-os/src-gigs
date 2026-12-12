# order-scout 镜像：server + worker 共用，compose 里用不同 command 起两个服务。
# npm 依赖走腾讯镜像（同 src-bills 的策略）。
FROM node:22-slim

# apt 换清华源；装 curl 供 healthcheck。
RUN sed -i 's|http://deb.debian.org|http://mirrors.tuna.tsinghua.edu.cn|g; s|http://security.debian.org|http://mirrors.tuna.tsinghua.edu.cn|g' \
        /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 启用 corepack 内置的 pnpm（版本由 package.json packageManager 字段锁定）。
RUN corepack enable

ARG NPM_REGISTRY=http://mirrors.cloud.tencent.com/npm/

# 先拷 manifest 装依赖（利用层缓存）。
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/shared/package.json packages/shared/
COPY packages/collectors/package.json packages/collectors/
COPY packages/skills/package.json packages/skills/
RUN npm config set registry "$NPM_REGISTRY" && pnpm install --frozen-lockfile

# 再拷源码并生成 Prisma client（占位连接串，真实 DATABASE_URL 运行时注入）。
COPY . .
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" pnpm generate

EXPOSE 3100

CMD ["pnpm", "--filter", "@os/server", "start"]
