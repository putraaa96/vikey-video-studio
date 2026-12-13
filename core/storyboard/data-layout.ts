/** Ukuran elemen data (dipakai resolver DAN komponen Remotion agar tinggi kotak selalu cocok). */
export const barRowHeight = (n: number) => (n <= 2 ? 210 : n === 3 ? 180 : n === 4 ? 150 : 130);
export const checklistRowHeight = (n: number) => (n <= 3 ? 150 : 124);
export const barChartHeight = (n: number, hasTitle: boolean) => 56 + n * barRowHeight(n) + (hasTitle ? 70 : 0);
export const checklistHeight = (n: number, hasTitle: boolean) => 44 + n * checklistRowHeight(n) + (hasTitle ? 70 : 0);
