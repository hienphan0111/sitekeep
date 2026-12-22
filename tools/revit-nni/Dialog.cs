using System.Drawing;
using F = System.Windows.Forms;

namespace NniCde;

// Use one scale for type, spacing and bounds. Revit supplies the DPI context.
// Rows measure themselves at the available width; only the body scrolls.
internal class Dialog : F.Form {
    private static readonly Color Blue = Color.FromArgb(0,84,155);
    private static readonly Color Ink = Color.FromArgb(25,49,75);
    private readonly F.Panel viewport = new() { AutoScroll=true };
    private readonly F.Panel body = new();
    private readonly F.Panel footer = new() { BackColor=Color.FromArgb(242,246,250) };
    private readonly List<Func<int,int,int>> rows = new();
    private readonly F.Label heading;
    private readonly F.Label subtitle;
    private readonly F.Button cancel;
    public readonly F.Button Next;
    private Font? normalFont, titleFont;
    private int scale;
    private bool fitting;
    private int Px(int value) => (int)Math.Round(value * scale / 96.0);
    private int MarginX => Px(22);

    private readonly bool singleAction;
    protected F.Label Subtitle=>subtitle;
    public Dialog(string title,string note,string action,bool singleAction=false) {
        this.singleAction=singleAction;
        Text="NNI-CDE  /  "+title;
        AutoScaleMode=F.AutoScaleMode.None;
        StartPosition=F.FormStartPosition.Manual;
        FormBorderStyle=F.FormBorderStyle.FixedDialog;
        ShowInTaskbar=MaximizeBox=MinimizeBox=false;
        BackColor=Color.White;
        ForeColor=Ink;
        viewport.Controls.Add(body);
        Controls.Add(viewport);
        Controls.Add(footer);
        heading=Label(title);
        heading.ForeColor=Blue;
        subtitle=Label(note);
        subtitle.ForeColor=Color.FromArgb(65,87,111);
        subtitle.BackColor=Color.FromArgb(238,245,252);
        cancel=MakeButton("Hủy");
        cancel.DialogResult=F.DialogResult.Cancel;
        Next=MakeButton(action);
        Next.BackColor=Blue;
        Next.ForeColor=Color.White;
        Next.FlatAppearance.BorderColor=Blue;
        Next.FlatAppearance.MouseOverBackColor=Color.FromArgb(0,66,128);
        Next.EnabledChanged+=(_,_)=>{
            Next.BackColor=Next.Enabled ? Blue : Color.FromArgb(222,230,238);
            Next.ForeColor=Next.Enabled ? Color.White : Ink;
            Next.FlatAppearance.BorderColor=Next.Enabled ? Blue : Color.FromArgb(190,204,217);
        };
        Next.DialogResult=F.DialogResult.OK;
        if(singleAction) {
            cancel.Dispose();
            footer.Controls.Add(Next);
            CancelButton=Next;
        } else {
            footer.Controls.AddRange(new F.Control[]{cancel,Next});
            CancelButton=cancel;
        }
        DpiChanged+=(_,e)=> {
            if(IsHandleCreated && Visible)
                BeginInvoke(new Action(()=>{if(!IsDisposed && Visible) Fit(F.Screen.FromControl(this).WorkingArea,DeviceDpi);}));
        };
    }

    protected override void OnLoad(EventArgs e) {
        base.OnLoad(e);
        Fit(F.Screen.FromPoint(F.Cursor.Position).WorkingArea,DeviceDpi);
    }

    protected override void Dispose(bool disposing) {
        base.Dispose(disposing);
        if(disposing) { normalFont?.Dispose(); titleFont?.Dispose(); }
    }

    private int RowHeight(int y,int width) {
        foreach(var place in rows) y=place(y,width)+Px(14);
        return y-Px(14)+Px(20);
    }

    // Shared with the offscreen layout tests (no Revit session required).
    internal void Fit(Rectangle work,int dpi) {
        if(fitting) return;
        fitting=true;
        SuspendLayout();
        body.SuspendLayout();
        try {
            if(scale!=dpi) {
                scale=dpi;
                var previous=normalFont;
                var oldTitle=titleFont;
                Font=normalFont=new Font("Segoe UI",14f*dpi/96f,GraphicsUnit.Pixel);
                heading.Font=titleFont=new Font("Segoe UI",20f*dpi/96f,FontStyle.Bold,GraphicsUnit.Pixel);
                previous?.Dispose();
                oldTitle?.Dispose();
            }
            subtitle.Padding=new F.Padding(Px(12),Px(9),Px(12),Px(9));
            var frame=SizeFromClientSize(Size.Empty);
            var width=Math.Min(Px(632),work.Width-frame.Width-Px(24));
            var heightLimit=work.Height-frame.Height-Px(24);
            int inset=MarginX;
            int bottom=Buttons(singleAction ? new[]{Next} : new[]{cancel,Next},Px(13),width-2*inset,true)+Px(13);
            var room=heightLimit-bottom;
            var contentWidth=width;
            int total=RowHeight(Px(17),contentWidth-2*inset);
            if(total>room) {
                contentWidth-=Math.Max(F.SystemInformation.VerticalScrollBarWidth,Px(18));
                total=RowHeight(Px(17),contentWidth-2*inset);
            }
            var visibleHeight=Math.Min(room,total);
            var size=SizeFromClientSize(new Size(width,visibleHeight+bottom));
            var position=Visible ? Location :
                new Point(work.Left+(work.Width-size.Width)/2,work.Top+(work.Height-size.Height)/2);
            Bounds=new Rectangle(Math.Max(work.Left,Math.Min(position.X,work.Right-size.Width)),
                Math.Max(work.Top,Math.Min(position.Y,work.Bottom-size.Height)),size.Width,size.Height);
            var previousScroll=viewport.AutoScrollPosition;
            viewport.AutoScrollPosition=Point.Empty;
            viewport.SetBounds(0,0,width,visibleHeight);
            body.SetBounds(0,0,contentWidth,total);
            if(Visible && previousScroll.Y<0)
                viewport.AutoScrollPosition=new Point(0,-previousScroll.Y);
            footer.SetBounds(0,visibleHeight,width,bottom);
        } finally {
            body.ResumeLayout(true);
            ResumeLayout(true);
            fitting=false;
        }
    }

    private T Put<T>(T control) where T:F.Control {
        control.TabIndex=body.Controls.Count;
        body.Controls.Add(control);
        return control;
    }

    private F.Label Caption(string text) => Put(new F.Label {
        Text=text,UseMnemonic=false,AutoSize=false,ForeColor=Ink
    });
    private int PlaceLabel(F.Label label,int x,int y,int width) {
        int height=label.GetPreferredSize(new Size(width,0)).Height;
        label.SetBounds(x,y,width,Math.Max(height,label.Font.Height+label.Padding.Vertical)+Px(2));
        return label.Bottom;
    }

    public F.Label Label(string text) {
        var label=Caption(text);
        rows.Add((y,width)=>PlaceLabel(label,MarginX,y,width));
        label.TextChanged+=(_,_)=>{if(Visible) Fit(F.Screen.FromControl(this).WorkingArea,DeviceDpi);};
        return label;
    }

    private F.TextBox Input(string name,string value) =>
        Put(new F.TextBox{Text=value,AccessibleName=name,ForeColor=Ink});
    private int PlaceInput(F.Label label,F.TextBox box,int x,int y,int width) {
        int top=PlaceLabel(label,x,y,width)+Px(4);
        box.SetBounds(x,top,width,box.PreferredHeight);
        return box.Bottom;
    }
    protected F.TextBox TextArea(string label,string value,int lines,bool readOnly) {
        var caption=Caption(label);
        var box=Input(label,value);
        box.Multiline=true;
        box.ScrollBars=F.ScrollBars.Vertical;
        box.ReadOnly=readOnly;
        box.BackColor=readOnly ? Color.FromArgb(245,248,251) : Color.White;
        box.Text=value.Replace("\r\n","\n").Replace("\n","\r\n");
        rows.Add((y,width)=>{
            int top=PlaceLabel(caption,MarginX,y,width)+Px(4);
            box.SetBounds(MarginX,top,width,Font.Height*lines+Px(16));
            return box.Bottom;
        });
        return box;
    }
    protected F.DateTimePicker OptionalDate(string name) {
        var caption=Caption(name);
        var picker=Put(new F.DateTimePicker{Format=F.DateTimePickerFormat.Custom,CustomFormat="dd/MM/yyyy",
            ShowCheckBox=true,Checked=false,AccessibleName=name});
        rows.Add((y,width)=>{
            int top=PlaceLabel(caption,MarginX,y,width)+Px(4);
            picker.SetBounds(MarginX,top,width,picker.PreferredHeight);
            return picker.Bottom;
        });
        return picker;
    }

    protected void ViewImage(Image picture) {
        var preview=Put(new F.PictureBox{Image=picture,SizeMode=F.PictureBoxSizeMode.Zoom,
            BackColor=Color.FromArgb(239,244,249),AccessibleName="Ảnh góc nhìn 3D"});
        rows.Add((y,width)=>{
            int height=Math.Min(Px(268),Math.Max(Px(126),(int)(width*(double)picture.Height/picture.Width)));
            preview.SetBounds(MarginX,y,width,height);
            return preview.Bottom;
        });
    }

    public F.TextBox Field(string label,string value) {
        var name=Caption(label);
        var box=Input(label,value);
        rows.Add((y,width)=>PlaceInput(name,box,MarginX,y,width));
        return box;
    }

    public (F.TextBox status,F.TextBox revision) Codes(string status,string revision) {
        var a=Caption("Mục đích sử dụng (Suitability)");
        var left=Input(a.Text,status);
        var b=Caption("Lần sửa đổi (Revision)");
        var right=Input(b.Text,revision);
        rows.Add((y,width)=>{
            var half=(width-Px(18))/2;
            var first=MarginX;
            if(half<Math.Max(a.PreferredWidth,b.PreferredWidth)) {
                int top=PlaceInput(a,left,first,y,width)+Px(12);
                return PlaceInput(b,right,first,top,width);
            }
            return Math.Max(PlaceInput(a,left,first,y,half),
                PlaceInput(b,right,first+width-half,y,half));
        });
        return (left,right);
    }

    private static F.Button MakeButton(string title) {
        var b=new F.Button {Text=title,UseMnemonic=false,FlatStyle=F.FlatStyle.Flat,
            BackColor=Color.White,ForeColor=Ink};
        b.FlatAppearance.BorderColor=Color.FromArgb(174,191,208);
        return b;
    }
    private int Buttons(F.Control[] items,int top,int width,bool alignRight) {
        int x=0, line=0;
        foreach(var item in alignRight ? Enumerable.Reverse(items) : items.AsEnumerable()) {
            bool isButton=item is F.Button;
            int ideal=F.TextRenderer.MeasureText(item.Text,item.Font).Width+Px(isButton?34:32);
            int w=Math.Min(width,Math.Max(ideal,Px(isButton?96:56)));
            int h=Math.Max(Px(isButton?37:26),item.GetPreferredSize(new Size(w,0)).Height+Px(4));
            if(x>0 && x+w>width) { top+=line+Px(8); x=line=0; }
            item.SetBounds(MarginX+(alignRight ? width-x-w : x),top,w,h);
            x+=w+Px(isButton?10:16);
            line=Math.Max(h,line);
        }
        return top+line;
    }
    public F.Button[] Actions(params string[] captions) {
        var items=captions.Select(c=>Put(MakeButton(c))).ToArray();
        rows.Add((y,width)=>Buttons(items,y,width,false));
        return items;
    }
    public F.CheckBox[] Options(params string[] captions) {
        var items=captions.Select(c=>Put(new F.CheckBox{Text=c,UseMnemonic=false})).ToArray();
        rows.Add((y,width)=>Buttons(items,y,width,false));
        return items;
    }
    public F.ComboBox Choice(object[] options,string name) {
        var caption=Caption(name);
        var box=Put(new F.ComboBox{DropDownStyle=F.ComboBoxStyle.DropDownList,AccessibleName=name});
        box.DropDown+=(_,_)=>{
            var room=F.Screen.FromControl(box).WorkingArea.Right-box.PointToScreen(Point.Empty).X;
            int longest=box.Items.Cast<object>().Select(o=>F.TextRenderer.MeasureText(o.ToString(),box.Font).Width)
                .DefaultIfEmpty().Max();
            box.DropDownWidth=Math.Max(box.Width,Math.Min(room,longest+Px(28)));
        };
        box.Items.AddRange(options);
        if(options.Length>0) box.SelectedIndex=0;
        var fullText=Caption("");
        box.SelectedIndexChanged+=(_,_)=>{
            if(Visible) Fit(F.Screen.FromControl(this).WorkingArea,DeviceDpi);
        };
        rows.Add((y,width)=>{
            int top=PlaceLabel(caption,MarginX,y,width)+Px(4);
            box.SetBounds(MarginX,top,width,box.PreferredHeight);
            string selected=box.SelectedItem?.ToString()??"";
            bool overflow=F.TextRenderer.MeasureText(selected,box.Font).Width>width-Px(30);
            fullText.Visible=overflow;
            if(!overflow) { fullText.Bounds=Rectangle.Empty; return box.Bottom; }
            fullText.Text=selected;
            return PlaceLabel(fullText,MarginX,box.Bottom+Px(4),width);
        });
        return box;
    }
    public T ListArea<T>(T list,string name,int lines=8) where T:F.Control {
        var caption=Caption(name);
        list.AccessibleName=name;
        Put(list);
        if(list is F.ListBox box) {
            box.IntegralHeight=false;
            box.HorizontalScrollbar=true;
        }
        rows.Add((y,width)=>{
            y=PlaceLabel(caption,MarginX,y,width)+Px(4);
            int height=(Font.Height+Px(4))*lines+Px(12);
            if(list is F.DataGridView grid) {
                int row=Font.Height+Px(12);
                grid.ColumnHeadersHeightSizeMode=F.DataGridViewColumnHeadersHeightSizeMode.AutoSize;
                if(grid.RowTemplate.Height!=row) {
                    grid.RowTemplate.Height=row;
                    foreach(F.DataGridViewRow r in grid.Rows) r.Height=row;
                }
                height=(Math.Min(lines,Math.Max(2,grid.Rows.Count))+1)*row;
            } else if(list is F.ListBox entries) {
                height=(Font.Height+Px(4))*Math.Min(lines,Math.Max(3,entries.Items.Count))+Px(12);
            }
            list.SetBounds(MarginX,y,width,height);
            return list.Bottom;
        });
        return list;
    }

    public void Ask() {
        if (ShowDialog()!=F.DialogResult.OK) throw new OperationCanceledException();
    }
    protected void ProgressBar() {
        var bar=Put(new F.ProgressBar{Style=F.ProgressBarStyle.Marquee,AccessibleName="Tiến độ"});
        rows.Add((y,width)=>{
            bar.SetBounds(MarginX,y,width,Px(14));
            return bar.Bottom;
        });
    }
    public static bool Confirm(string address) {
        using var prompt=new ServerConfirmationDialog(address);
        return prompt.ShowDialog()==F.DialogResult.OK;
    }
    public static void Tell(string text) {
        using var prompt=new NoticeDialog(text,false);
        prompt.ShowDialog();
    }
    public static void Error(string text) {
        using var prompt=new NoticeDialog(text,true);
        prompt.ShowDialog();
    }
    public static T Wait<T>(string title,Func<CancellationToken,Task<T>> fn,string? file=null) {
        using var progress=new ProgressDialog(title,file);
        return progress.Run(fn);
    }
}
