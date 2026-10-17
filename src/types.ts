/**
 * 目录树节点
 */
export interface DirTreeNode {
    /** 目录名 */
    name: string;
    /** 完整相对路径 */
    path: string;
    /** 代码行数 */
    lines: number;
    /** 文件数 */
    fileCount: number;
    /** 子目录 */
    children: Map<string, DirTreeNode>;
}

/**
 * 统计结果
 */
export interface CountResult {
    /** 总行数 */
    totalLines: number;
    /** 总文件数 */
    totalFiles: number;
    /** 目录树根节点 */
    directoryTree: DirTreeNode;
    /** 按扩展名分布 */
    byExtension: Map<string, number>;
    /** 统计时间戳 */
    timestamp: number;
}

/**
 * 插件配置
 */
export interface ExtensionConfig {
    /** 要排除的目录名称列表 */
    excludeDirectories: string[];
    /** 要排除的文件名模式 */
    excludeFiles: string[];
    /** 用户自定义排除模式（gitignore 风格 glob，匹配工作区相对路径） */
    excludePatterns: string[];
    /** 是否使用 gitignore */
    useGitignore: boolean;
    /** 是否忽略 git submodule */
    excludeSubmodules: boolean;
    /** 防抖延迟时间（毫秒） */
    debounceDelay: number;
}

/**
 * 详情面板视图类型
 */
export enum DetailViewType {
    ByDirectory = 'byDirectory',
    ByExtension = 'byExtension'
}
