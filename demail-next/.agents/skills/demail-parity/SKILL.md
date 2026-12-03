---
name: demail-parity
description: Use when porting a Warmbly capability to Demail, adding an agent or MCP workflow, or auditing parity and release coverage.
---

# Demail parity

Read [product goals](../../../docs/port-map/DEMAIL_GOALS.md) and find the existing entry in the [port map](../../../docs/port-map/README.md).

1. Trace the Warmbly feature from normal entry points through permissions, service, storage and background processing. Read relevant tests and migrations for edge cases and compatibility. Use existing ledgers to find the source and verify uncertain claims against it.
2. Locate the corresponding Demail workflow before opening new work. Record the current implementation, missing behavior and verification evidence. Reuse shared service logic and port reference cases where appropriate.
3. For agent-capable workflows, identify the MCP tools needed to inspect, configure, execute and verify the feature. Use existing service permissions and validation. Define how clients recover after retries, asynchronous work or required user actions.
4. Update the existing map entry with source references, Demail entry points, MCP coverage and test evidence. Keep unverified cases open. Count source inventory, implemented behavior and verified behavior independently.
