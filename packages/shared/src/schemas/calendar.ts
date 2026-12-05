import { z } from "zod";
import {
  AssignmentAccessTierSchema,
  EventStatusSchema,
  TaskPrioritySchema,
  TaskStatusSchema,
} from "../enums.js";
import { IsoDateSchema } from "./common.js";

export const CalendarViewSchema = z.enum(["day", "week", "month"]);
export type CalendarView = z.infer<typeof CalendarViewSchema>;

export const CalendarQuerySchema = z.object({
  view: CalendarViewSchema.default("month"),
  date: IsoDateSchema.optional(),
  include: z.enum(["all", "events", "tasks"]).default("all"),
});
export type CalendarQuery = z.infer<typeof CalendarQuerySchema>;

export const CalendarEventEntrySchema = z.object({
  id: z.string().uuid(),
  eventCode: z.string(),
  title: z.string(),
  eventType: z.string(),
  clientName: z.string(),
  localDate: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  venue: z.string(),
  status: EventStatusSchema,
  myAccessTier: AssignmentAccessTierSchema.nullable(),
});

export const CalendarTaskEntrySchema = z.object({
  id: z.string().uuid(),
  taskCode: z.string(),
  title: z.string(),
  eventId: z.string().uuid(),
  eventCode: z.string(),
  eventTitle: z.string(),
  assignedTo: z.string().uuid(),
  assignedToName: z.string(),
  localDate: z.string(),
  dueAt: z.string(),
  priority: TaskPrioritySchema,
  status: TaskStatusSchema,
  isOverdue: z.boolean(),
});

export const CalendarResponseSchema = z.object({
  timezone: z.string(),
  view: CalendarViewSchema,
  anchorDate: z.string(),
  windowStartIso: z.string(),
  windowEndIso: z.string(),
  summary: z.object({
    eventsThisMonth: z.number().int().nonnegative(),
    tasksThisMonth: z.number().int().nonnegative(),
    weeklyTaskDeadlines: z.number().int().nonnegative(),
    eventsCount: z.number().int().nonnegative(),
    tasksCount: z.number().int().nonnegative(),
  }),
  events: z.array(CalendarEventEntrySchema),
  tasks: z.array(CalendarTaskEntrySchema),
});
