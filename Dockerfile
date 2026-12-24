FROM node:22-alpine

LABEL org.opencontainers.image.source="https://github.com/munjalkaran/free-llm-router-mcp"
LABEL org.opencontainers.image.licenses="MIT"
LABEL io.modelcontextprotocol.server.name="io.github.munjalkaran/free-llm-router-mcp"

WORKDIR /app
COPY --chown=node:node package.json LICENSE README.md server.json ./
COPY --chown=node:node bin/free-llm-router-mcp.mjs ./bin/free-llm-router-mcp.mjs

USER node
ENTRYPOINT ["node", "/app/bin/free-llm-router-mcp.mjs"]
