"use client";
import { useParams } from "next/navigation";
import { TaskForm } from "@/features/Tasks";
export default function Page() { const { id } = useParams<{ id: string }>(); return <TaskForm id={id} />; }
