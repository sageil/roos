ARG BASE
FROM ${BASE}

RUN command -v pnpm >/dev/null || npm install -g pnpm@11.6.0
