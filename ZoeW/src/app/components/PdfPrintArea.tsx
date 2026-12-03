import { uiState } from '../../core/state';
import { useStore } from '../hooks/useStore';

export interface PdfTableView {
    title: string;
    headers: string[];
    rows: string[][];
    totalRow: { cells: string[]; spans?: (number | undefined)[] };
    footer: React.ReactNode;
}

export function PdfPrintArea() {
    useStore(uiState);
    const table = uiState.pdfExportView as PdfTableView | null;
    if (!table) return null;
    return (
        <>
            <h2>{table.title}</h2>
            <table>
                <thead><tr>{table.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                    {table.rows.map((cells, i) => (
                        <tr key={i}>{cells.map((c, j) => <td key={j}>{c}</td>)}</tr>
                    ))}
                    <tr className="export-total-row">
                        {table.totalRow.cells.map((c, j) => (
                            <td key={j} colSpan={table.totalRow.spans ? table.totalRow.spans[j] : undefined}>{c}</td>
                        ))}
                    </tr>
                </tbody>
            </table>
            <p className="export-footer">{table.footer}</p>
        </>
    );
}
