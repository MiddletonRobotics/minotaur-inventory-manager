"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import prisma from "@/prisma/prisma";
import { createActionLogger } from "@/server/action-logger";
import { writeAuditLog } from "@/server/audit";
import { authenticate } from "@/server/session";

const checkoutLogger = createActionLogger("checkouts");
const CheckoutSchema = z.object({
    projectId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive("Quantity must be at least 1."),
    note: z.string().trim().max(500, "Note is too long.").optional(),
});

const CheckInSchema = z.object({
    quantity: z.coerce.number().int().positive("Quantity must be at least 1."),
});

export type CheckoutActionState = | { error?: string; success?: string; } | undefined;

async function requireCheckoutUser() {
    const session = await authenticate();

    if (!session) redirect("/login");
    
    return session;
}

function revalidateCheckoutPaths(categoryId: number, projectId: number) {
    revalidatePath("/inventory");
    revalidatePath(`/inventory/${categoryId}`);
    revalidatePath("/projects");
    revalidatePath(`/projects/${projectId}`);
    revalidatePath("/audit");
}

export async function checkoutItem(itemId: number, categoryId: number, _previousState: CheckoutActionState, formData: FormData): Promise<CheckoutActionState> {
    const session = await requireCheckoutUser();
    const parsed = CheckoutSchema.safeParse({
        projectId: formData.get("projectId"),
        quantity: formData.get("quantity"),
        note: formData.get("note") || undefined,
    });

    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message ?? "Invalid checkout information." };
    }

    const { projectId, quantity, note } = parsed.data;
    const result = await prisma.$transaction(
    	async (tx) => {
        	const item = await tx.item.findUnique({
            	where: { id: itemId },
                	include: {
                    	checkouts: {
                            where: {
                                project: {
                                    status: "ACTIVE",
                                },
                            },
                            select: {
                                quantityCheckedOut: true,
                        	},
                        },
                    },
                });

                if (!item || item.categoryId !== categoryId) {
                    return { error: "Part does not exist." };
                }

                const project = await tx.project.findUnique({
                	where: { id: projectId },
                    select: {
                        id: true,
                        name: true,
                    	status: true,
                    },
                });

                if (!project || project.status !== "ACTIVE") {
                    return { error: "The selected project is not active." };
                }

                const used = item.checkouts.reduce((total, checkout) => total + checkout.quantityCheckedOut, 0);
                const available = item.quantity - used;

                if (quantity > available) {
                    return {
                        error: `Only ${available} ${available === 1 ? "part is" : "parts are"} currently available.`,
                    };
                }

                const existingCheckout = await tx.projectCheckout.findUnique({
                	where: {
                        projectId_partId: {
                            projectId,
                            partId: item.id,
                        },
                    },
                });

                let quantityAfter = quantity;

                if (existingCheckout) {
                    quantityAfter = existingCheckout.quantityCheckedOut + quantity;
                    await tx.projectCheckout.update({
                        where: {
                            id: existingCheckout.id,
                        },
                        data: {
                            quantityCheckedOut: quantityAfter,
                            lastModifiedById: Number(session.user.id),
                            ...(note ? { note } : {}),
                        },
                    });
                } else {
                    await tx.projectCheckout.create({
                    	data: {
                            projectId: project.id,
                            partId: item.id,
                            quantityCheckedOut: quantity,
                        	note: note ?? null,
                            checkedOutById: Number(session.user.id),
                            lastModifiedById: Number(session.user.id),
                        },
                    });
                }

                await writeAuditLog(tx, {
                    action: "PART_CHECKED_OUT",
                    entityId: item.id,
                	entityName: item.name,
                    summary: `Checked out ${quantity} ${quantity === 1 ? "unit" : "units"} of "${item.name}" to "${project.name}".`,
                    performedById: Number(session.user.id),
                    details: {
                        projectId: project.id,
                        projectName: project.name,
                        partNumber: item.partNumber,
                        quantity,
                        quantityCheckedOutAfter: quantityAfter,
                        note: note ?? "",
                    },
                });

                return {
                    success: `Checked out ${quantity} ${quantity === 1 ? "unit" : "units"} to ${project.name}.`,
                };
            },
        );

    if (result.error) {
        checkoutLogger.rejected(session, "Part checkout", result.error, {
            itemId,
            categoryId,
            projectId,
            quantity,
        });

        return result;
    }

    checkoutLogger.completed(session, "Part checkout", {
        itemId,
        categoryId,
        projectId,
        quantity,
    });

    revalidateCheckoutPaths(categoryId, projectId);

    return result;
}

export async function checkInItem(checkoutId: number, projectId: number, _previousState: CheckoutActionState, formData: FormData): Promise<CheckoutActionState> {
    const session = await requireCheckoutUser();
    const parsed = CheckInSchema.safeParse({
        quantity:formData.get("quantity"),
    });

    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message ?? "Invalid check-in quantity." };
    }

    const { quantity } = parsed.data;
    const result = await prisma.$transaction(
        async (tx) => {
            const checkout = await tx.projectCheckout.findUnique({
            	where: { id: checkoutId },
                include: {
                    project: {
                        select: {
                            id: true,
                            name: true,
                            status: true,
                        },
                    },
                    part: {
                        select: {
                            id: true,
                            name: true,
                            partNumber: true,
                            categoryId: true,
                        },
                    },
                },
            });

            if (!checkout || checkout.projectId !== projectId) {
                return { error: "Checkout does not exist." };
            }

            if (checkout.project.status !== "ACTIVE"	) {
                return { error: "Parts cannot be checked in from an archived project." };
            }

            if (checkout.quantityCheckedOut <= 0) {
                return { error: "This part is not currently checked out." };
            }

            if (quantity > checkout.quantityCheckedOut) {
                return {
                    error: `Only ${checkout.quantityCheckedOut} ${checkout.quantityCheckedOut === 1 ? "unit is" : "units are"} checked out to this project.`,
                };
            }

            const quantityAfter = checkout.quantityCheckedOut - quantity;

            await tx.projectCheckout.update({
                where: { id: checkout.id },
                data: { 
					quantityCheckedOut: quantityAfter,
                    lastModifiedById: Number(session.user.id),
                },
            });

            await writeAuditLog(tx, {
                action: "PART_CHECKED_IN",
                entityId: checkout.part.id,
                entityName: checkout.part.name,
                summary: `Checked in ${quantity} ${quantity === 1 ? "unit" : "units"} of "${checkout.part.name}" from "${checkout.project.name}".`,
                performedById: Number(session.user.id),
                details: {
                    projectId: checkout.project.id,
                    projectName: checkout.project.name,
                    partNumber: checkout.part.partNumber,
                    quantity,
                    quantityCheckedOutAfter: quantityAfter,
                },
        	});

            return {
                success: quantityAfter === 0 ? `${checkout.part.name} was fully checked back in.` : `${quantity} ${quantity === 1 ? "unit was" : "units were"} checked back in.`,
                categoryId: checkout.part.categoryId,
            };
        }
	);

    if (result.error) {
        checkoutLogger.rejected(session, "Part check-in", result.error, {
            checkoutId,
            projectId,
            quantity,
        });

        return result;
    }

    checkoutLogger.completed(session, "Part check-in", {
        checkoutId,
        projectId,
        quantity,
    });

    revalidateCheckoutPaths(result.categoryId, projectId);

    return { success: result.success };
}
