import { z } from "zod";
import {
  AssignmentAccessTierSchema,
  CurrencyCodeSchema,
  EventStatusSchema,
  TaskPrioritySchema,
  TaskStatusSchema,
} from "../enums.js";

export const DashboardActivityEntrySchema = z.object({
  id: z.string().uuid(),
  kind: z.string(),
  title: z.string(),
  subtitle: z.string(),
  actorName: z.string().nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().uuid().nullable(),
  targetCode: z.string().nullable(),
  createdAt: z.string(),
});

export const DashboardAttentionTaskSchema = z.object({
  id: z.string().uuid(),
  taskCode: z.string(),
  title: z.string(),
  eventId: z.string().uuid(),
  eventTitle: z.string(),
  assignedTo: z.string().uuid(),
  assignedToName: z.string(),
  dueAt: z.string(),
  priority: TaskPrioritySchema,
  status: TaskStatusSchema,
  isOverdue: z.boolean(),
  isDueSoon: z.boolean(),
});

export const AdminDashboardResponseSchema = z.object({
  kpis: z.object({
    totalClients: z.number().int().nonnegative(),
    totalEnquiries: z.number().int().nonnegative(),
    upcomingEvents: z.number().int().nonnegative(),
    confirmedBookings: z.number().int().nonnegative(),
    pendingPayments: z.number().int().nonnegative(),
    outstandingBalances: z.string(),
    primaryCurrency: CurrencyCodeSchema,
  }),
  currencyBreakdown: z.array(
    z.object({
      currency: CurrencyCodeSchema,
      outstandingBalance: z.string(),
      totalPaid: z.string(),
    }),
  ),
  upcomingEvents: z.array(
    z.object({
      id: z.string().uuid(),
      eventCode: z.string(),
      title: z.string(),
      clientName: z.string(),
      eventDate: z.string(),
      startTime: z.string(),
      venue: z.string(),
      status: EventStatusSchema,
    }),
  ),
  recentActivity: z.array(DashboardActivityEntrySchema),
  attentionTasks: z.array(DashboardAttentionTaskSchema),
});

export const CoordinatorDashboardQuerySchema = z.object({
  tab: z.enum(["all", "overdue", "due_soon", "completed"]).default("all"),
});
export type CoordinatorDashboardQuery = z.infer<
  typeof CoordinatorDashboardQuerySchema
>;

export const CoordinatorDashboardResponseSchema = z.object({
  kpis: z.object({
    assignedTasksTotal: z.number().int().nonnegative(),
    pendingCount: z.number().int().nonnegative(),
    inProgressCount: z.number().int().nonnegative(),
    completedCount: z.number().int().nonnegative(),
  }),
  upcomingAssignedEvents: z.array(
    z.object({
      id: z.string().uuid(),
      eventCode: z.string(),
      title: z.string(),
      clientName: z.string(),
      eventDate: z.string(),
      startTime: z.string(),
      venue: z.string(),
      status: EventStatusSchema,
      assignmentRole: z.string().nullable(),
      accessTier: AssignmentAccessTierSchema.nullable(),
    }),
  ),
  recentActivity: z.array(DashboardActivityEntrySchema),
  attentionTasks: z.array(DashboardAttentionTaskSchema),
});
