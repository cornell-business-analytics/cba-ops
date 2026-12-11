import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "cba-ops";
export default defineRailway(() => {
  const cbaOps = service("cba-ops", {
    source: github("cornell-business-analytics/cba-ops", { branch: "main", checkSuites: false, rootDirectory: "/apps/backend" }),
    build: { buildEnvironment: "V3", builder: "dockerfile", dockerfilePath: "Dockerfile" },
    start: "/bin/sh -c \"uv run uvicorn app.main:app --host 0.0.0.0 --port $PORT\"",
    healthcheck: "/health",
    healthcheckTimeout: 60,
    preDeploy: "uv run alembic upgrade head",
    replicas: { "us-east4-eqdc4a": 1 },
  });

  return project("CBA-ops", {
    variables: { managed: false },
    resources: [cbaOps],
  });
});
