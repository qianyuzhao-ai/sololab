import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../../components/ui/button.tsx";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table.tsx";

const meta = { title: "shadcn/Table 表格", component: Table } satisfies Meta<typeof Table>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Table>
      <TableCaption>模型调用用量</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">模型</TableHead>
          <TableHead scope="col">状态</TableHead>
          <TableHead scope="col" className="text-right">
            已知 token
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>deepseek-flash</TableCell>
          <TableCell>正常</TableCell>
          <TableCell className="text-right tabular-nums">12,345</TableCell>
        </TableRow>
        <TableRow data-state="selected">
          <TableCell>deepseek-v4-pro</TableCell>
          <TableCell>已选中</TableCell>
          <TableCell className="text-right tabular-nums">6,789</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};

export const Wrapping: Story = {
  render: () => (
    <div className="w-80 rounded-lg border border-border">
      <Table className="caption-top">
        <TableCaption className="mt-0 p-3 text-left text-foreground">服务商配置</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="h-auto whitespace-normal p-3 text-muted-foreground">
              服务商 / 说明
            </TableHead>
            <TableHead scope="col" className="p-3 text-right text-muted-foreground">
              操作
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell className="whitespace-normal p-3">
              自定义模型服务商，较长的说明会在单元格内换行。
            </TableCell>
            <TableCell className="p-3 text-right">
              <Button type="button" variant="ghost">
                配置
              </Button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <Table>
      <TableCaption>模型列表</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">模型</TableHead>
          <TableHead scope="col">状态</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell colSpan={2} className="h-24 text-center text-muted-foreground">
            还没有模型，请刷新列表或添加自定义模型。
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};
