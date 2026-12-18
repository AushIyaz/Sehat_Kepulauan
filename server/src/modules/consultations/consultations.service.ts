import type { CreateConsultationInput } from "@sehatkepulauan/shared";
import { listConsultationsStub } from "./consultations.repository.js";

export async function listConsultations() {
  return listConsultationsStub();
}

export async function createConsultation(_input: CreateConsultationInput) {
  return { stub: true as const };
}
