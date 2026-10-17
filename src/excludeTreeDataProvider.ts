import * as vscode from 'vscode';
import { getConfig } from './config';

/**
 * 排除规则视图节点
 */
export class ExcludePatternItem extends vscode.TreeItem {
    constructor(public readonly pattern: string) {
        super(pattern, vscode.TreeItemCollapsibleState.None);

        this.contextValue = 'excludePattern';
        this.iconPath = new vscode.ThemeIcon('circle-slash');
        this.tooltip = new vscode.MarkdownString(
            `\`${pattern}\`\n\n匹配工作区相对路径（gitignore 风格 glob）\n\n点击右侧按钮可移除`
        );
    }
}

/**
 * 空列表时的提示节点
 */
class ExcludeHintItem extends vscode.TreeItem {
    constructor() {
        super('尚未添加排除规则', vscode.TreeItemCollapsibleState.None);

        this.contextValue = 'excludeHint';
        this.iconPath = new vscode.ThemeIcon('info');
        this.description = '点击标题栏的 + 添加';
        this.tooltip = new vscode.MarkdownString(
            '示例：\n\n- `third_party/` 排除该目录\n- `**/*.min.js` 排除压缩产物\n- `assets/*.bin` 排除指定目录下的文件'
        );
    }
}

/**
 * 「排除规则」视图数据提供者
 *
 * 直接读写 codeLineCounter.excludePatterns 配置，
 * 配置写入后由 vscode 的配置变更事件驱动刷新。
 */
export class ExcludePatternsTreeDataProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<vscode.TreeItem | undefined | null | void> =
        new vscode.EventEmitter<vscode.TreeItem | undefined | null | void>();

    readonly onDidChangeTreeData: vscode.Event<vscode.TreeItem | undefined | null | void> =
        this._onDidChangeTreeData.event;

    /**
     * 刷新视图
     */
    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: vscode.TreeItem): Thenable<vscode.TreeItem[]> {
        // 排除规则是平铺列表，没有子节点
        if (element) {
            return Promise.resolve([]);
        }

        const patterns = getConfig().excludePatterns;

        if (patterns.length === 0) {
            return Promise.resolve([new ExcludeHintItem()]);
        }

        return Promise.resolve(patterns.map(pattern => new ExcludePatternItem(pattern)));
    }
}

/**
 * 创建「排除规则」视图
 */
export function createExcludePatternsView(
    context: vscode.ExtensionContext,
    provider: ExcludePatternsTreeDataProvider
): vscode.TreeView<vscode.TreeItem> {
    const treeView = vscode.window.createTreeView('codeLineCounterExcludes', {
        treeDataProvider: provider
    });

    context.subscriptions.push(treeView);

    return treeView;
}
