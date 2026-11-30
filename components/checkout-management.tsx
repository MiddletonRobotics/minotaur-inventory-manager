"use client";

import { useState, useTransition } from "react";
import ActionMenu, { actionMenuItemCSS } from "@/components/ui/action-menu";
import Window from "@/components/ui/window";
import { checkInItem } from "@/server/checkout";

type ProjectCheckoutActionsProps = {
    checkoutId: number;
    projectId: number;
    partName: string;
    quantityCheckedOut: number;
};

export default function ProjectCheckoutActions({ checkoutId, projectId, partName, quantityCheckedOut }: ProjectCheckoutActionsProps) {
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    function closeWindow() {
        setError(null);
        setOpen(false);
    }

    return (
        <>
            <ActionMenu>
                <button type="button" className={actionMenuItemCSS} onClick={() => setOpen(true)}>
                    Check In Part
                </button>
            </ActionMenu>

            <Window open={open} onClose={closeWindow} title="Check In Part" description={partName}>
                <form
                    className="space-y-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        const formData = new FormData(event.currentTarget);

                        startTransition(async () => {
                            const result = await checkInItem(checkoutId, projectId, undefined, formData);
                            if (result?.error) {
                                setError(result.error);
                                return;
                            }

                            closeWindow();
                        });
                    }}
                >
                    <div className="space-y-2">
                        <label className="block text-sm font-medium text-fg">Quantity to Check In</label>
                        <input
                            name="quantity"
                            type="number"
                            min={1}
                            max={quantityCheckedOut}
                            defaultValue={quantityCheckedOut}
                            required
                            className="w-full rounded-md border border-border bg-input px-3 py-2.5 text-sm text-fg outline-none transition-colors focus:border-gray-400"
                        />
                        <p className="text-xs text-fg-dim">
                            {quantityCheckedOut} {quantityCheckedOut === 1 ? "unit is" : "units are"} currently checked out to this project.
                        </p>
                    </div>

                    {error && <p className="text-sm text-accent">{error}</p>}

                    <div className="border-t border-border pt-4">
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={closeWindow} className="rounded-md border border-border px-4 py-2 text-sm text-fg-muted transition-colors hover:text-fg">
                                Cancel
                            </button>
                            <button type="submit" disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60">
                                {pending ? "Checking In..." : "Check In"}
                            </button>
                        </div>
                    </div>
                </form>
            </Window>
        </>
    );
}
