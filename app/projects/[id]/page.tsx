import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Navbar from "@/components/navbar";
import ProjectCheckoutActions from "@/components/checkout-management";
import prisma from "@/prisma/prisma";
import { authenticate } from "@/server/session";

type ProjectPageProps = {
    params: Promise<{ id: string; }>;
};

export default async function ProjectPage({ params }: ProjectPageProps) {
    const session = await authenticate();

    if (!session) redirect("/login");

    const { id } = await params;

    const projectId = Number(id);

    if (!Number.isInteger(projectId)) notFound();

    const project = await prisma.project.findUnique({
        where: {
            id: projectId,
        },
        include: {
            checkouts: {
                where: {
                    quantityCheckedOut: { gt: 0 },
                },
                orderBy: {
                    checkedOutAt: "asc",
                },
                include: {
                    part: {
                        include: {
                            vendor: true,
                            location: {
                                include: { parent: true,},
                            },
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
                    },
                },
            },
        },
    });

    if (!project) notFound();

    return (
        <>
            <Navbar />
            <main className="min-h-[calc(100vh-64px)] w-full px-4 py-10 font-bricolage sm:px-8">
                <div className="mx-auto max-w-6xl">
                    <div className="mb-8 flex items-center gap-2 text-sm text-fg-muted">
                        <Link href="/projects" className="transition-colors hover:text-fg">Projects</Link>
                        <span>/</span>
                        <span className="text-fg">{project.name}</span>
                    </div>

                    <div className="mb-10">
                        <h1 className="text-center text-4xl font-black uppercase tracking-widest text-fg">{project.name}</h1>
                        {project.description && (
                            <p className="mx-auto mt-3 max-w-2xl text-center text-sm text-fg-muted">{project.description}</p>
                        )}

                        {project.status === "ARCHIVED" && (
                            <p className="mt-3 text-center text-sm text-fg-dim">Archived Project</p>
                        )}
                    </div>

                    {project.checkouts.length === 0 ? (
                        <p className="text-center text-sm text-fg-muted">No parts are currently checked out to this project.</p>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border border-border bg-card">
                            <table className="w-full min-w-250 border-collapse text-left text-sm">
                                <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
                                    <tr>
                                        <th className="px-4 py-3 font-semibold">Part</th>
                                        <th className="px-4 py-3 font-semibold">PN</th>
                                        <th className="px-4 py-3 font-semibold">Vendor</th>
                                        <th className="px-4 py-3 font-semibold">Location</th>
                                        <th className="px-4 py-3 font-semibold">Total</th>
                                        <th className="px-4 py-3 font-semibold">Used</th>
                                        <th className="px-4 py-3 font-semibold">Available</th>
                                        <th className="px-4 py-3 font-semibold">In Project</th>

                                        {project.status === "ACTIVE" && (
                                            <th className="px-4 py-3 text-right font-semibold">Actions</th>
                                        )}
                                    </tr>
                                </thead>

                                <tbody>
                                    {project.checkouts.map((checkout) => {
                                            const item = checkout.part;
                                            const used = item.checkouts.reduce((total, currentCheckout) => total + currentCheckout.quantityCheckedOut, 0);
                                            const available = item.quantity - used;

                                            return (
                                                <tr key={checkout.id} className="border-b border-border last:border-b-0">
                                                    <td className="px-4 py-3 text-fg">
                                                        <div className="font-medium">{item.name}</div>
                                                        <div className="mt-1 text-xs text-fg-muted">{item.description}</div>
                                                    </td>
                                                    <td className="px-4 py-3 text-fg-muted">{item.partNumber}</td>
                                                    <td className="px-4 py-3 text-fg-muted">{item.vendor.name}</td>
                                                    <td className="px-4 py-3 text-fg-muted">{item.location ? item.location.parent ? `${item.location.parent.name} / ${item.location.name}` : item.location.name : "Not set"}</td>
                                                    <td className="px-4 py-3 text-fg-muted">{item.quantity}</td>
                                                    <td className="px-4 py-3 text-fg-muted">{used}</td>
                                                    <td className="px-4 py-3 font-semibold text-fg">{available}</td>
                                                    <td className="px-4 py-3 font-semibold text-fg">{checkout.quantityCheckedOut}</td>

                                                    {project.status === "ACTIVE" && (
                                                        <td className="px-4 py-3 text-right">
                                                            <ProjectCheckoutActions checkoutId={checkout.id} projectId={project.id} partName={item.name} quantityCheckedOut={checkout.quantityCheckedOut} />
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        },
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </main>
        </>
    );
}