# 河海大学校园导航（NiceGUI 源码版）

在浏览器里查看河海大学常州校区地图、选择起终点和途经点，并查询步行或骑行路线。项目包含 **25 个地点和 57 条道路**。Python 用 NiceGUI 提供界面，C++ 负责地点名称检索和路线计算。道路长度根据规划底图估算，耗时根据模拟行进速度和路段延时计算。

## 在 Windows 上启动

准备 64 位 Python 3.10 或更新版本，以及支持 C++17 的编译器，例如 Visual Studio Build Tools 的 C++ 工具或 MinGW-w64。用 PyCharm 终端或 PowerShell 打开项目根目录，依次执行下面的命令。

```powershell
python -m pip install -r requirements.txt
python build_native.py
python app.py
```

启动后保持终端开着，并访问 [校园导航](http://127.0.0.1:8080)。在终端按 `Ctrl+C` 停止服务。日常启动只需运行 `python app.py`。修改 C++ 源码后，先停止程序，再运行 `python build_native.py` 更新动态库。

启动时可以用 `--port 8081` 改用其他端口，也可以用 `--no-browser` 跳过自动打开浏览器。

## 使用方法

1. 在「将地点设为」选择起点、终点或途经点，然后点击地图上的地点。也可以输入完整名称，例如「图书馆」，按回车或点击「检索」。起点、终点和途经点的下拉框支持用部分名称筛选。
2. 选好起终点后，选择步行或骑行，再选择「距离最短」或「平缓好走」。最多可添加 5 个途经点，可以保持添加顺序，也可以让程序自动排序。
3. 点击「查询路线」查看蓝色路线、距离、预计耗时和路段明细。点击「重置」会清除查询结果和起终点。
4. 点击地图上的道路可切换黄色高亮。在「道路设置」中可以封闭或恢复所选路段的单向或双向通行。每个打开的页面各自保存临时封路设置。

骑行使用可骑行的大路，优先绕开 5 号图书馆。步行在路线代价接近时优先经过图书馆。「平缓好走」避开台阶，并在距离相近时优先选择大路。

## 文件说明

| 文件 | 负责什么 |
| --- | --- |
| [`README.md`](README.md) | 项目说明，包含启动步骤、界面用法和各文件的职责。 |
| [`app.py`](app.py) | NiceGUI 程序入口。`NavigationPage` 创建地图区、路线规划和道路设置面板，保存当前页面的起终点、途经点和封路状态。`search_place()` 处理地点名称检索，`query()` 调用路线引擎并展示结果。 |
| [`campus_map.py`](campus_map.py) | 把底图、地点轮廓和道路坐标画成可交互的 SVG 地图。`CampusMap` 负责选点、选路、缩放和拖动。更新路线时，它按行进顺序拼接折线，清理共用路段上多画的折返线。 |
| [`navigation.py`](navigation.py) | Python 与 C++ 的接口。通过 `ctypes` 加载动态库。`catalog()` 读取地点和道路表，`find_place()` 把地点名称转成编号，`plan()` 把起终点、途经点、出行方式、偏好和封路交给 C++，再把结果转成 Python 字典。 |
| [`cpp/navigation.cpp`](cpp/navigation.cpp) | C++17 路线引擎。定义地点表和道路表，用 `std::unordered_map` 建立名称到编号的索引，用邻接表和 Dijkstra 算法规划路线。它还负责自动排列途经点、处理禁行方向、计算路线距离和耗时。 |
| [`assets/campus-plan.jpg`](assets/campus-plan.jpg) | 浏览器显示的校园规划底图。地点标记、道路和路线高亮都绘制在这张图上。 |
| [`assets/geometry.json`](assets/geometry.json) | 地图的绘制坐标。`places` 中的 `shape` 和 `anchor` 分别描述地点轮廓和编号标记的位置，`roads` 中的坐标点描述路段折线。坐标以原底图像素为单位，键 `4-19` 对应地图上的 5 号和 20 号。 |
| [`build_native.py`](build_native.py) | 编译脚本。查找本机的 C++17 编译器，把 `cpp/navigation.cpp` 编译为动态库。Windows 上生成 `native/navigation.dll`，供 Python 加载。 |
| [`requirements.txt`](requirements.txt) | Python 依赖清单。固定使用 `nicegui==3.10.0`，由 `pip` 安装。 |

### 本地生成的文件

- `native/navigation.dll` 是 Windows 上编译生成的路线算法库。搜索地点和计算路线时，Python 会调用库里的 C++ 函数。
- `__pycache__/*.pyc` 是 Python 自动生成的字节码缓存，供后续启动时使用。

## 一次查询如何完成

1. **找到地点。** 页面收到「图书馆」后，通过 `navigation.find_place()` 调用 C++ 的 `nav_find_place()`。哈希表查到内部编号 `4`，地图将它显示为 **5 号**。内部编号从 `0` 开始，地图编号从 `1` 开始。
2. **计算路线。** C++ 将每条道路表示为两条反向的有向边。单向封路时，只禁用对应的边。Dijkstra 在可通行的边上找路线，并沿前驱路段倒推出经过顺序。使用自动排序时，程序会比较各个途经点顺序的代价。
3. **显示结果。** `navigation.plan()` 把经过的路段、距离和耗时交回页面。`app.py` 显示查询结果，`campus_map.py` 依据 `geometry.json` 的坐标在底图上绘制蓝线。
