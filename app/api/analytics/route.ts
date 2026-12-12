import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canViewAnalytics } from "@/lib/permissions";

export const dynamic = "force-dynamic";

type MonthRow = { month: Date; total: number | bigint | null; customer_count: bigint };
type NewCustomerRow = { id: number; name: string; earliest: Date };

export async function GET(request: Request) {
  try {
    const session = await getSession();
    if (!session || !canViewAnalytics(session.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { searchParams } = new URL(request.url);
    const now = new Date();
    const month = searchParams.get("month") ?? now.getUTCMonth();
    const year = searchParams.get("year") ?? now.getUTCFullYear();

    // Get start and end of the selected month
    const startOfMonth = new Date(Date.UTC(Number(year), Number(month), 1, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(Number(year), Number(month) + 1, 0, 23, 59, 59, 999));

    // Get start and end of the previous month
    const startOfPrevMonth = new Date(Date.UTC(Number(year), Number(month) - 1, 1, 0, 0, 0));
    const endOfPrevMonth = new Date(Date.UTC(Number(year), Number(month), 0, 23, 59, 59, 999));

    // Range covering the last 12 months (from now), used by the monthly chart
    const startOf12Months = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
    const startOfNextMonthFromNow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

    const [
      monthlyRevenue,
      prevMonthRevenue,
      customer427Spending,
      customer427PrevSpending,
      customer427Bills,
      monthlyRows,
      newCustomerRows,
      fixedExpense,
    ] = await Promise.all([
      // Current month revenue
      prisma.bill.aggregate({
        _sum: { amount: true },
        where: { dateCreated: { gte: startOfMonth, lte: endOfMonth } },
      }),
      // Previous month revenue
      prisma.bill.aggregate({
        _sum: { amount: true },
        where: { dateCreated: { gte: startOfPrevMonth, lte: endOfPrevMonth } },
      }),
      // Current month spending for customer 427
      prisma.bill.aggregate({
        _sum: { amount: true },
        where: {
          customerId: 427,
          dateCreated: { gte: startOfMonth, lte: endOfMonth },
        },
      }),
      // Previous month spending for customer 427
      prisma.bill.aggregate({
        _sum: { amount: true },
        where: {
          customerId: 427,
          dateCreated: { gte: startOfPrevMonth, lte: endOfPrevMonth },
        },
      }),
      // Detailed bills for customer 427 in current month
      prisma.bill.findMany({
        where: {
          customerId: 427,
          dateCreated: { gte: startOfMonth, lte: endOfMonth },
        },
        orderBy: { dateCreated: "desc" },
      }),
      // Monthly revenue + bill count for the last 12 months, grouped in one query
      prisma.$queryRaw<MonthRow[]>`
        SELECT date_trunc('month', "dateCreated") AS month,
               COALESCE(SUM("amount"), 0) AS total,
               COUNT("customerId") AS customer_count
        FROM "Bill"
        WHERE "dateCreated" >= ${startOf12Months}
          AND "dateCreated" < ${startOfNextMonthFromNow}
        GROUP BY 1
      `,
      // Customers whose earliest dateUsed falls within the selected month
      prisma.$queryRaw<NewCustomerRow[]>`
        SELECT c."id", c."name", MIN(d) AS earliest
        FROM "Customer" c
        CROSS JOIN LATERAL unnest(c."dateUsed") AS d
        GROUP BY c."id", c."name"
        HAVING MIN(d) >= ${startOfMonth} AND MIN(d) <= ${endOfMonth}
        ORDER BY c."id" DESC
      `,
      // Fixed expense for the selected month/year
      prisma.fixedExpense.findUnique({
        where: {
          month_year: {
            month: Number(month),
            year: Number(year),
          },
        },
      }),
    ]);

    // Customer 427 spending change
    const currentSpending = customer427Spending._sum.amount || 0;
    const previousSpending = customer427PrevSpending._sum.amount || 0;
    const spendingChange = previousSpending ? ((currentSpending - previousSpending) / previousSpending) * 100 : 0;

    // Build the 12-month series (most recent first), filling months without bills with 0
    const monthlyByKey = new Map<string, { total: number; customer_count: number }>();
    for (const row of monthlyRows) {
      const d = new Date(row.month);
      monthlyByKey.set(`${d.getUTCFullYear()}-${d.getUTCMonth()}`, {
        total: Number(row.total ?? 0),
        customer_count: Number(row.customer_count),
      });
    }
    const monthlyData = Array.from({ length: 12 }, (_, i) => {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1, 0, 0, 0));
      const hit = monthlyByKey.get(`${start.getUTCFullYear()}-${start.getUTCMonth()}`);
      return {
        month: start,
        total: hit?.total ?? 0,
        customer_count: hit?.customer_count ?? 0,
      };
    });

    // Filter out months with zero revenue
    const nonZeroMonths = monthlyData.filter((m) => m.total > 0);

    // New customers: earliest dateUsed is within the selected month
    const newCustomers = newCustomerRows.map((row) => ({
      id: row.id,
      name: row.name,
      dateCreated: new Date(row.earliest).getTime(),
    }));

    // Calculate month-over-month changes
    const currentRevenue = monthlyRevenue._sum.amount || 0;
    const previousRevenue = prevMonthRevenue._sum.amount || 0;
    const revenueChange = previousRevenue ? ((currentRevenue - previousRevenue) / previousRevenue) * 100 : 0;

    return NextResponse.json({
      revenue: currentRevenue,
      previousRevenue: previousRevenue,
      revenueChange: revenueChange,
      customer427Spending: currentSpending,
      customer427PrevSpending: previousSpending,
      customer427SpendingChange: spendingChange,
      customer427Bills: customer427Bills,
      newCustomers: newCustomers,
      totalNewCustomers: newCustomers.length,
      allMonthsData: nonZeroMonths,
      fixedExpense: fixedExpense ? {
        id: fixedExpense.id,
        amount: fixedExpense.amount,
        month: fixedExpense.month,
        year: fixedExpense.year,
      } : null,
    });
  } catch (error) {
    console.error("Error in analytics:", error);
    return NextResponse.json(
      { error: "Failed to fetch analytics data", details: error },
      { status: 500 }
    );
  }
}
