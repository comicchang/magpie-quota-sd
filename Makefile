.PHONY: help check typecheck test build validate pack

help: ## Show available targets
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*##/ {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

typecheck: ## Run TypeScript type checking (tsc --noEmit)
	pnpm run typecheck

test: ## Run bundled unit and repository hygiene tests
	pnpm test

build: ## Bundle plugin into dev.s2m.magpie-quota-sd.sdPlugin/bin/plugin.js
	pnpm run build

validate: ## Validate Stream Deck plugin manifest and layout
	pnpm run sd:validate

pack: ## Package .streamDeckPlugin installer into dist/
	pnpm run sd:pack

check: typecheck test build ## Run offline CI checks (typecheck, test, build)
