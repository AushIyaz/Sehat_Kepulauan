import type { CreateTransportUpdateInput } from "@sehatkepulauan/shared";
import { listTransportUpdatesStub } from "./transport.repository.js";

export async function listTransportUpdates() {
  return listTransportUpdatesStub();
}

export async function createTransportUpdate(_input: CreateTransportUpdateInput) {
  // TODO Iterasi 1: insert, received_at_server diisi server (BR-05).
  return { stub: true as const };
}
