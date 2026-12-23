/**
 * Built-in sample question bank text (Chinese) demonstrating:
 * - Single choice (单选题)
 * - Multiple choice (多选题)
 * - True / False (判断题)
 * - Reference answers & explanations
 */

export const SAMPLE_RAW_TEXT = `一、单项选择题

1. HTTP 协议中，表示“资源未找到”的状态码是（  ）。
A. 200
B. 301
C. 404
D. 500
答案：C
解析：404 Not Found 表示服务器无法找到请求的资源；200 为成功，301 为永久重定向，500 为服务器内部错误。

2. 在关系型数据库中，用于唯一标识表中每一行记录的约束称为（  ）。
A. 外键（Foreign Key）
B. 主键（Primary Key）
C. 索引（Index）
D. 视图（View）
答案：B
解析：主键具有唯一性和非空性，用于唯一标识表中的每一条记录。

3. Git 中，以下哪条命令用于将当前工作区的修改暂存到暂存区（Stage）？
A. git commit
B. git push
C. git add
D. git status
答案：C
解析：git add 将修改加入暂存区，git commit 将暂存区内容提交到本地仓库。

4. 二分查找（Binary Search）算法要求待查找的线性表必须满足的条件是（  ）。
A. 链式存储且无序
B. 顺序存储且按关键字有序
C. 仅要求元素互不相同
D. 元素个数必须为 2 的幂次
答案：B
解析：二分查找需要通过下标随机访问中间元素，并依据有序性缩小查找区间。

二、多项选择题

5. 以下关于浏览器本地存储（localStorage）的说法中，正确的有（  ）。
A. 数据存储在用户浏览器本地，不会随每次 HTTP 请求自动发送到服务器
B. 关闭浏览器标签页后，已保存的数据仍然保留
C. 存储容量通常远大于 Cookie（一般约 5MB）
D. 可以在不同主域名之间默认共享数据
答案：ABC
解析：localStorage 遵循同源策略，不同主域名之间无法直接共享数据。

6. 下列属于常见版本控制系统或开源协议的有（  ）。
A. Git
B. MIT License
C. Apache-2.0
D. PNG
答案：ABC
解析：PNG 是一种无损压缩位图图像格式，不属于版本控制系统或开源协议。

三、判断题

7. HTTPS 是在 HTTP 基础上通过 TLS/SSL 协议提供加密传输与身份校验的。（  ）
答案：正确
解析：HTTPS = HTTP + TLS/SSL，可防止数据在传输过程中被窃听或篡改。

8. 在 JavaScript 中，使用 const 声明的对象（Object），其内部属性也完全不可修改。（  ）
答案：错误
解析：const 仅保证变量绑定的引用不可重新赋值，对象内部属性仍可修改（需使用 Object.freeze 才会浅冻结）。

9. Word 文档的 .docx 格式本质上是一个包含 XML 文件的 ZIP 压缩包。（  ）
答案：正确
解析：.docx 遵循 Office Open XML (OOXML) 标准，正文位于压缩包内的 word/document.xml。

10. 栈（Stack）是一种遵循“先进先出（FIFO）”原则的线性数据结构。（  ）
答案：错误
解析：栈遵循“后进先出（LIFO）”原则；队列（Queue）才遵循“先进先出（FIFO）”。
`;

export const SAMPLE_TEMPLATE_NO_ANSWER = `一、选择题
1. 计算机网络中，TCP 协议工作在 OSI 七层模型的哪一层？
A. 网络层
B. 传输层
C. 会话层
D. 应用层

2. 以下属于无损压缩图像格式的是（  ）。
A. JPEG
B. PNG
C. WebP（有损模式）
D. MP3

二、判断题
3. 固态硬盘（SSD）依靠高速旋转的磁盘碟片进行数据读写。（  ）
4. 二进制数 1010 对应的十进制数值是 10。（  ）
`;
