import * as vscode from 'vscode';
import { CountResult, DetailViewType, StatQuickPickItem } from './types';
import { formatNumber } from './counter';

/**
 * 显示统计详情面板
 */
export function showDetailPanel(result: CountResult): void {
    const quickPick = vscode.window.createQuickPick<StatQuickPickItem>();
    quickPick.placeholder = '选择视图类型查看统计详情';
    quickPick.matchOnDescription = true;
    quickPick.matchOnDetail = true;

    // 设置按钮用于切换视图
    quickPick.buttons = [
        {
            iconPath: new vscode.ThemeIcon('folder'),
            tooltip: '按目录/包查看'
        },
        {
            iconPath: new vscode.ThemeIcon('file'),
            tooltip: '按扩展名查看'
        }
    ];

    let currentView: DetailViewType = DetailViewType.ByDirectory;

    /**
     * 更新 QuickPick 项
     */
    function updateItems(viewType: DetailViewType): void {
        const items: StatQuickPickItem[] = [];

        if (viewType === DetailViewType.ByDirectory) {
            quickPick.placeholder = '📁 按目录/包分布';

            const sorted = [...result.byDirectory.entries()].sort((a, b) => b[1] - a[1]);
            for (const [key, value] of sorted) {
                items.push({
                    label: `$(folder) ${key}`,
                    description: formatNumber(value),
                    detail: `行数`,
                    viewType: DetailViewType.ByDirectory,
                    value
                });
            }
        } else {
            quickPick.placeholder = '📝 按扩展名分布';

            const sorted = [...result.byExtension.entries()].sort((a, b) => b[1] - a[1]);
            for (const [ext, value] of sorted) {
                const label = ext === '<no-ext>' ? '$(file) <无扩展名>' : `$(file) ${ext}`;
                items.push({
                    label,
                    description: formatNumber(value),
                    detail: `行数`,
                    viewType: DetailViewType.ByExtension,
                    value
                });
            }
        }

        // 添加分隔符和统计摘要
        const totalLabel = '━━━ 统计摘要 ━━━';
        items.unshift({
            label: totalLabel,
            kind: vscode.QuickPickItemKind.Separator,
            viewType: currentView,
            value: 0
        });

        items.unshift({
            label: `$(file-text) 总行数: ${formatNumber(result.totalLines)}`,
            description: `${formatNumber(result.totalFiles)} 个文件`,
            detail: '点击任意项可复制统计值',
            viewType: currentView,
            value: result.totalLines
        });

        quickPick.items = items;
    }

    // 初始化显示
    updateItems(currentView);

    // 处理按钮点击
    quickPick.onDidTriggerButton((button) => {
        const buttons = quickPick.buttons;
        const folderButtonIndex = 0;
        const fileButtonIndex = 1;

        if (button === buttons[folderButtonIndex]) {
            currentView = DetailViewType.ByDirectory;
            updateItems(currentView);
        } else if (button === buttons[fileButtonIndex]) {
            currentView = DetailViewType.ByExtension;
            updateItems(currentView);
        }
    });

    // 处理选择项（点击复制到剪贴板）
    quickPick.onDidChangeSelection((selection) => {
        if (selection.length > 0 && selection[0].value > 0) {
            vscode.env.clipboard.writeText(formatNumber(selection[0].value));
            vscode.window.showInformationMessage(`已复制: ${selection[0].label} = ${formatNumber(selection[0].value)} 行`);
        }
    });

    // 隐藏时销毁
    quickPick.onDidHide(() => {
        quickPick.dispose();
    });

    quickPick.show();
}

/**
 * 显示无工作区提示
 */
export function showNoWorkspaceMessage(): void {
    vscode.window.showInformationMessage('Code Line Counter: 请先打开一个工作区文件夹');
}

/**
 * 显示统计中提示
 */
export function showCountingMessage(): void {
    vscode.window.showInformationMessage('Code Line Counter: 正在统计中...');
}
