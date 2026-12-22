import {
  ActionSuccessResponseSchema,
  CreateTaskRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  PERMISSIONS,
  TaskDetailResponseSchema,
  TaskItemSchema,
  TasksListQuerySchema,
  TasksListResponseSchema,
  TaskQueryRequestSchema,
  UpdateTaskRequestSchema,
  UpdateTaskStatusRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  createSupabaseTasksService,
  type TasksService,
} from "../../application/services/operations/tasks.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

const listTasksRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Tasks"],
  summary:
    "List tasks across Overview buckets, List view, or My Tasks with dynamic urgency flags",
  request: { query: TasksListQuerySchema },
  responses: {
    200: {
      description: "Tasks list, KPI counters, and optional overview buckets",
      content: { "application/json": { schema: TasksListResponseSchema } },
    },
  },
});

const createTaskRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Tasks"],
  summary: "Create a task under an event and notify its assignee (Admin)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateTaskRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Created task",
      content: { "application/json": { schema: TaskItemSchema } },
    },
  },
});

const getTaskRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Tasks"],
  summary: "Fetch task drawer detail with event context and activity log",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Task detail",
      content: { "application/json": { schema: TaskDetailResponseSchema } },
    },
    404: {
      description: "Task not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateTaskRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Tasks"],
  summary: "Edit task assignment, priority, due date, or details (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateTaskRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated task",
      content: { "application/json": { schema: TaskItemSchema } },
    },
    409: {
      description: "Optimistic concurrency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateTaskStatusRoute = createRoute({
  method: "patch",
  path: "/{id}/status",
  tags: ["Tasks"],
  summary:
    "Update status, checklist, and optional progress note on an assigned task",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateTaskStatusRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Updated task",
      content: { "application/json": { schema: TaskItemSchema } },
    },
    403: {
      description: "Task is not assigned to caller",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const queryTaskRoute = createRoute({
  method: "post",
  path: "/{id}/query",
  tags: ["Tasks"],
  summary: "Send an administrator query to the staff member assigned to a task",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: TaskQueryRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Query sent",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    404: {
      description: "Task not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteTaskRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Tasks"],
  summary: "Soft-delete a task (Administrator only)",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Task archived",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Task not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createTasksRouter(
  deps: AppDependencies,
  service: TasksService = createSupabaseTasksService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.TASK_READ_OWN));

  router.openapi(listTasksRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listTasks({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.TASK_MANAGE_ALL)),
  );
  router.use("/", forMethods(["POST"], resolveIdempotencyMiddleware(deps)));
  router.openapi(createTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createTask({
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(created, 201);
  });

  router.openapi(getTaskRoute, async (c) => {
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const detail = await service.getTaskDetail({ id, userSupabase });
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Task was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.use(
    "/:id",
    forMethods(["PATCH"], requirePermission(PERMISSIONS.TASK_MANAGE_ALL)),
  );
  router.openapi(updateTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateTask({
      id,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.use(
    "/:id/status",
    forMethods(
      ["PATCH"],
      requirePermission(PERMISSIONS.TASK_UPDATE_OWN_STATUS),
    ),
  );
  router.openapi(updateTaskStatusRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateTaskStatus({
      id,
      input,
      actor: auth,
      userSupabase,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.use("/:id/query", forMethods(["POST"], requireAdmin()));
  router.openapi(queryTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    await service.queryTask({
      id,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      { ok: true as const, message: "Query sent to the assigned staff member." },
      200,
    );
  });

  router.use("/:id", forMethods(["DELETE"], requireAdmin()));
  router.openapi(deleteTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteTask({
      id,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      { ok: true as const, message: "Task archived successfully." },
      200,
    );
  });

  return router;
}
