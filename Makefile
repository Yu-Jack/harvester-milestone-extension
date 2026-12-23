.PHONY: release build

# Supports both:
#   make release v0.2.0
#   make release TAG=v0.2.0
ifeq (release,$(firstword $(MAKECMDGOALS)))
  RELEASE_ARG := $(word 2,$(MAKECMDGOALS))
  ifneq ($(RELEASE_ARG),)
    $(eval $(RELEASE_ARG):;@:)
  endif
endif

TAG ?= $(RELEASE_ARG)

build:
	npm run build

release:
	@if [ -z "$(TAG)" ]; then \
		echo "Usage: make release v0.2.0"; \
		exit 1; \
	fi
	@./scripts/release-mac.sh "$(TAG)"
