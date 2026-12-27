/** ECharts, réduit à ce que le site emploie. Il n'est chargé qu'au premier graphique. */

import {
  BarChart, BoxplotChart, CandlestickChart, CustomChart, FunnelChart, GaugeChart, GraphChart, HeatmapChart, LineChart, MapChart, PieChart, RadarChart, SankeyChart, ScatterChart,
  SunburstChart, TreemapChart,
} from 'echarts/charts';
import {
  CalendarComponent, DataZoomInsideComponent, DataZoomSliderComponent, GeoComponent, GraphicComponent, GridComponent, LegendComponent, LegendScrollComponent, MarkAreaComponent,
  MarkLineComponent, RadarComponent, TitleComponent, TooltipComponent, VisualMapContinuousComponent,
} from 'echarts/components';
import { init, registerMap, use } from 'echarts/core';
import type { EChartsType } from 'echarts/core';
import { LabelLayout } from 'echarts/features';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';

use([
  BarChart, BoxplotChart, CandlestickChart, CustomChart, FunnelChart, GaugeChart, GraphChart, HeatmapChart, LineChart, MapChart, PieChart, RadarChart, SankeyChart, ScatterChart, SunburstChart,
  TreemapChart, CalendarComponent, DataZoomInsideComponent, DataZoomSliderComponent, GeoComponent, GraphicComponent, GridComponent, LegendComponent, LegendScrollComponent, MarkAreaComponent,
  MarkLineComponent, RadarComponent, TitleComponent, TooltipComponent, VisualMapContinuousComponent, LabelLayout, CanvasRenderer, SVGRenderer,
]);

export { init, registerMap };
export type { EChartsType };
