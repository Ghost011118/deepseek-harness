# Agent Note: Independent plugin marketplace and governor packages

Status: implemented

English | [中文](2026-08-28-independent-plugin-marketplace-governor.zh.md)

## Problem

Plugin discovery and Profile admission management have different dependencies, failure modes, and deployment needs. Sharing one Host Remote and one Client bundle allows stale browser artifacts or partial deployment to call methods the active Host does not provide, and prevents either capability from being installed alone.

## Decision

Inventory and marketplace operations remain under `pluginInventory` in `dsh-host-plugin-inventory` and `dsh-client-ui-settings-plugin-inventory`. Profile admission policy moves to `pluginGovernor` in `dsh-host-plugin-governor` and `dsh-client-ui-settings-plugin-governor`.

Each Client package registers its own Settings tabs and depends only on its matching Remote. Inventory registers `all` and `marketplace`; governor registers `manage`. The base Web bundle does not preinsert either capability. A Web Profile activates either published bundle through its own `dsh.profile.bundles` list, so installing both produces exactly one Host/Client pair for each capability.

## Alternatives considered

**Keep one package and hide tabs conditionally.** This retains one artifact with two incompatible dependency sets and cannot prevent stale Client code from calling a missing Host method.

**Keep one Host Remote but split only the Client.** This leaves governance coupled to inventory installation and does not provide independently publishable Host packages.

## Consequences

Deployments must include the matching Host and Client package for each capability. Each Client package mounts only its own generated Remote contribution; the shared API Remote assembly contains neither optional namespace. Generated Typert artifacts, package manifests, tests, and documentation cover each package independently and the composed three-tab Settings result.
