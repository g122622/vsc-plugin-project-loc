import ignore from 'ignore';

/**
 * 用户自定义排除模式（对应视图里的“排除规则”，写法与 VSCode 搜索面板的
 * files to exclude 一致，即 gitignore 风格的 glob）：
 *
 *   third_party/     排除该目录（含其中所有内容）
 *   **\/*.min.js     排除任意层级下的匹配文件
 *   assets/*.bin     排除指定目录下的匹配文件
 *
 * 缓存已编译的匹配器，模式列表变化时自动重建。
 */

/** 上次编译所用的模式列表指纹 */
let cachedKey: string | null = null;

/** 编译后的匹配器 */
let matcher: ReturnType<typeof ignore> | null = null;

/**
 * 获取（并在必要时重建）匹配器
 */
function getMatcher(patterns: string[]): ReturnType<typeof ignore> | null {
    const key = patterns.join('\n');
    if (key === cachedKey) {
        return matcher;
    }

    cachedKey = key;
    matcher = null;

    const valid = patterns.filter(p => typeof p === 'string' && p.trim() !== '');
    if (valid.length === 0) {
        return null;
    }

    const instance = ignore();
    for (const pattern of valid) {
        try {
            instance.add(pattern);
        } catch (error) {
            // 单个非法模式不影响其余模式
            console.warn(`Code Line Counter: 忽略非法的排除模式 "${pattern}"`, error);
        }
    }

    matcher = instance;
    return matcher;
}

/**
 * 判断相对路径是否命中用户自定义的排除模式
 * @param relativePath 相对于工作区根目录的路径（posix 或平台风格均可）
 * @param patterns 排除模式列表
 */
export function shouldIgnoreByExcludePatterns(relativePath: string, patterns: string[]): boolean {
    if (patterns.length === 0) {
        return false;
    }

    const posixPath = relativePath.split('\\').join('/');
    if (posixPath === '') {
        return false;
    }

    const instance = getMatcher(patterns);
    if (!instance) {
        return false;
    }

    try {
        // ignore 包对绝对路径或含 .. 的路径会抛错
        return instance.ignores(posixPath);
    } catch {
        return false;
    }
}
