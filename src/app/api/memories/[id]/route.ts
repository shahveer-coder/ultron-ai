import {
  handleDeleteMemory,
  handleUpdateMemory,
} from "@/lib/memory/handlers";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleUpdateMemory(request, id);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleDeleteMemory(request, id);
}
