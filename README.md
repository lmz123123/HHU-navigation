# 河海大学校园导航（NiceGUI 源码版）

在浏览器里查看校园地图、选择起终点和途经点，并查询步行或骑行路线。Python 用 NiceGUI 提供界面，C++ 负责路线计算。

## 八个文件各有什么用

| 文件 | 用途 |
| --- | --- |
| `app.py` | 程序入口。创建网页和路线规划面板，接收起终点、途经点和路线偏好，显示查询结果。 |
| `campus_map.py` | 绘制校园地图、建筑轮廓和道路，处理地图选点、缩放以及路线高亮。 |
| `navigation.py` | 用 Python 的 `ctypes` 调用 C++ 动态库，把查询条件传给路线引擎，再读回路线、距离和耗时。 |
| `cpp/navigation.cpp` | 路线引擎源码。用邻接表和 Dijkstra 算法计算路线，处理途经顺序、步行和骑行、道路类型及临时封路。 |
| `assets/campus-plan.jpg` | 浏览器中显示的校园规划底图。 |
| `assets/geometry.json` | 保存地图上的建筑轮廓和道路坐标，用来对齐可点击区域和路线。 |
| `build_native.py` | 调用本机 C++17 编译器。Windows 上生成 `native/navigation.dll`，供 `navigation.py` 加载。 |
| `requirements.txt` | Python 依赖清单，指定安装 `nicegui==3.10.0`。 |

## 在 Windows 上启动

准备 64 位 Python 3.10 或更新版本，以及支持 C++17 的编译器，例如 Visual Studio Build Tools 的 C++ 工具或 MinGW-w64。

在 PyCharm 终端或 PowerShell 里逐条执行。

```powershell
cd "C:\Users\Lenovo\Desktop\校园导航-NiceGUI源码版"
python -m pip install -r requirements.txt
python build_native.py
python app.py
```

首次启动时先安装依赖并编译。以后可以直接运行 `python app.py`，修改了 C++ 源码再重新编译。

启动后保持终端开着。如果浏览器没有自动打开，访问 [校园导航](http://127.0.0.1:8080)。在终端按 `Ctrl+C` 停止服务。
