import type { CreateFollowUpInput } from "@sehatkepulauan/shared";
import { listFollowUpsStub } from "./followUps.repository.js";

export async function listFollowUps() {
  return listFollowUpsStub();
}

export async function createFollowUp(_input: CreateFollowUpInput) {
  return { stub: true as const };
}
