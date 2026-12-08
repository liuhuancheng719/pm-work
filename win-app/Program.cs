namespace PmWork.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        var server = new ServerController();
        using var form = new MainForm(server);
        Application.ApplicationExit += (_, _) => server.Stop();
        Application.Run(form);
    }
}
