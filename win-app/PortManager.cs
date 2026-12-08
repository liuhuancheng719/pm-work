using System.Net;
using System.Net.Sockets;

namespace PmWork.Desktop;

internal static class PortManager
{
    internal const int DefaultPort = 3000;

    internal static int FindAvailablePort(HashSet<int> excluded)
    {
        for (var port = DefaultPort; port <= 3050; port++)
        {
            if (!excluded.Contains(port) && TryBind(port) is int available)
                return available;
        }

        return TryBind(0) ?? throw new IOException("无法找到可用的本地端口。");
    }

    private static int? TryBind(int port)
    {
        using var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        socket.ExclusiveAddressUse = true;
        try
        {
            socket.Bind(new IPEndPoint(IPAddress.Loopback, port));
            return ((IPEndPoint)socket.LocalEndPoint!).Port;
        }
        catch (SocketException)
        {
            return null;
        }
    }
}
