import { prisma } from "@/lib/prisma";
import { getUtcDayBounds, normalizeForSearch } from "@/lib/utils";

export const getBills = async (query: string, date?: string) => {
  try {
    let startOfDay, endOfDay;
    if (date) {
      const selectedDate = new Date(date);
      startOfDay = new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth(), selectedDate.getUTCDate(), 0, 0, 0));
      endOfDay = new Date(Date.UTC(selectedDate.getUTCFullYear(), selectedDate.getUTCMonth(), selectedDate.getUTCDate(), 23, 59, 59, 999));
    } else {
      const currentDate = new Date();
      startOfDay = new Date(Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth(), currentDate.getUTCDate(), 0, 0, 0));
      endOfDay = new Date(Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth(), currentDate.getUTCDate(), 23, 59, 59, 999));
    }
    const searchTerm = query.trim();

    let customerIds: number[] | undefined;
    if (searchTerm) {
      const customers = await prisma.customer.findMany({
        select: { id: true, name: true },
      });
      const normalizedQuery = normalizeForSearch(searchTerm);
      customerIds = customers
        .filter((c) =>
          normalizeForSearch(c.name).includes(normalizedQuery)
        )
        .map((c) => c.id);

      if (customerIds.length === 0) {
        return [];
      }
    }
    const dateFilter = {
      dateCreated: {
        gte: startOfDay,
        lte: endOfDay,
      },
    }
    const where = {
      ...(query ? (date ? dateFilter : {}) : dateFilter),
      ...(customerIds ? { customerId: { in: customerIds } } : {}),
    }
    return prisma.bill.findMany({
      where,
      include: {
        customer: {
          select: {
            name: true,
          },
        },
        createdBy: {
          select: {
            name: true,
          },
        },
      },
      orderBy: {
        dateCreated: "desc",
      },
    });
  } catch (error) {
    console.error("Error fetching bills:", error);
    throw new Error("Failed to fetch contact data");
  }
};

export const getCustomers = async (query: string) => {
  try {
    const contacts = await prisma.customer.findMany({
      where: {
        name: {
          contains: query,
          mode: "insensitive"
        },
      },
      orderBy: {
        id: 'desc',
      }
    });
    return contacts;
  } catch (error) {
    throw new Error("Failed to fetch contact data");
  }
};

export const getTotalMonth = async () => {
  try {
    const currentDate = new Date();
    const startOfMonth = new Date(Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth(), 1, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1, 1, 0, 0, 0));

    const totalAmount = await prisma.bill.aggregate({
      _sum: {
        amount: true,
      },
      where: {
        dateCreated: {
          gte: startOfMonth,
          lt: endOfMonth,
        },
      },
    });
    return totalAmount._sum.amount;
  } catch (error) {
    throw new Error("Failed to fetch contact data");
  }
};

export const getTotalDate = async (date?: string) => {
  try {
    const { startOfDay, endOfDay } = getUtcDayBounds(date);

    const totalAmount = await prisma.bill.aggregate({
      _sum: {
        amount: true,
      },
      where: {
        dateCreated: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
    });
    return totalAmount._sum.amount;
  } catch (error) {
    throw new Error("Failed to fetch contact data");
  }
};

/**
 * Tổng tiền + số bill theo từng ngày trong tháng hiện tại (UTC), từ ngày 1 đến hôm nay.
 * Dùng 1 query GROUP BY thay vì ~60 query tuần tự.
 */
export const getTotalByDayOfMonth = async () => {
  try {
    const currentDate = new Date();
    const currentMonth = currentDate.getUTCMonth();
    const currentYear = currentDate.getUTCFullYear();
    const currentDay = currentDate.getUTCDate();

    const startOfMonth = new Date(Date.UTC(currentYear, currentMonth, 1, 0, 0, 0));
    const startOfNextMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 1, 0, 0, 0));

    const rows = await prisma.$queryRaw<
      { day: Date; total: number | null; count: bigint }[]
    >`
      SELECT date_trunc('day', "dateCreated") AS day,
             COALESCE(SUM("amount"), 0) AS total,
             COUNT(*) AS count
      FROM "Bill"
      WHERE "dateCreated" >= ${startOfMonth}
        AND "dateCreated" < ${startOfNextMonth}
      GROUP BY 1
    `;

    const byDay = new Map<number, { total: number; count: number }>();
    for (const row of rows) {
      byDay.set(new Date(row.day).getUTCDate(), {
        total: Number(row.total ?? 0),
        count: Number(row.count),
      });
    }

    const dailyTotals = [];
    for (let day = 1; day <= currentDay; day++) {
      const hit = byDay.get(day);
      dailyTotals.push({
        date: new Date(Date.UTC(currentYear, currentMonth, day, 0, 0, 0)),
        total: hit?.total ?? 0,
        totalBill: hit?.count ?? 0,
      });
    }

    return dailyTotals;
  } catch (error) {
    throw new Error("Failed to fetch daily totals up to the current date");
  }
};
export const getBillById = async (billId: number) => {
  try {
    const bill = await prisma.bill.findUnique({
      where: {
        id: billId,
      },
      include: {
        customer: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!bill) {
      return null
    }
    return bill;
  } catch (error) {
    return null
  }
};